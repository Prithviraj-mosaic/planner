import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { Client } from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { afterEach, expect, test } from "vitest";
import { type Planner, serveAgent } from "./agentConnection.ts";
import { agentTools } from "./mcpTools.ts";

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

/** Connects a real MCP client, and keeps everything that is written to it. */
async function connect(findPlanner: () => Promise<Planner>) {
  const toServer = new PassThrough();
  const toClient = new PassThrough();
  let written = "";
  toClient.on("data", (data) => {
    written += data;
  });
  const served = serveAgent(
    findPlanner,
    new StdioServerTransport(toServer, toClient),
  );
  const client = new Client(
    { name: "test", version: "1.0.0" },
    { capabilities: { elicitation: {} } },
  );
  // The client library has no transport for streams, but the server's fits.
  await client.connect(new StdioServerTransport(toClient, toServer));
  closing.push(
    () => served.close(),
    () => client.close(),
  );
  const call = async (name = "search_plans", input: object = { query: "" }) => {
    const answer = await client.callTool({ name, arguments: { ...input } });
    const [first] = answer.content;
    return {
      text: first?.type === "text" ? first.text : "",
      isError: answer.isError ?? false,
    };
  };
  return { client, call, written: () => written };
}

async function listen(answer: RequestListener, port = 0) {
  const server: Server = createServer(answer);
  await new Promise<void>((resolve) => {
    server.listen(port, "127.0.0.1", resolve);
  });
  const stop = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
  closing.push(stop);
  const { port: used } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${used}`, port: used, stop };
}

const works =
  (seen: (string | undefined)[] = []): RequestListener =>
  (request, response) => {
    seen.push(request.headers.authorization);
    const result = { content: [{ type: "text", text: "It works." }] };
    response.end(`event: message\ndata: ${JSON.stringify({ result })}\n\n`);
  };

test("agent.TOKEN.3: it stays connected while the planner stops and starts", async () => {
  let planner: Planner | null = null;
  const { client, call } = await connect(async () => {
    if (!planner) throw new Error('Start it with "planner start".');
    return planner;
  });
  // The tools are known before the planner ever ran.
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name)).toEqual([
    ...Object.keys(agentTools),
    "approve_in_chat",
  ]);
  const off = { text: 'Start it with "planner start".', isError: true };
  expect(await call()).toEqual(off);

  const seen: string[] = [];
  const first = await listen(works(seen));
  planner = { url: first.url, token: "one", secret: "s" };
  expect(await call()).toEqual({ text: "It works.", isError: false });
  await first.stop();
  expect((await call()).text).toContain("did not answer");
  await listen(works(seen), first.port);
  planner = { url: first.url, token: "two", secret: "s" };
  expect((await call()).text).toBe("It works.");
  expect(seen).toEqual(["Bearer one", "Bearer two"]);
});

test("agent.TOKEN.2: no answer or error shows the token", async () => {
  const token = "secret-token";
  const secret = "secret-of-the-person";
  let planner = { url: "http://127.0.0.1:1", token, secret };
  const { call, written } = await connect(async () => planner);
  // Nothing listens there.
  expect((await call()).isError).toBe(true);
  // A header cannot hold this, and the error about it quotes the header.
  planner = { ...planner, token: `${token}\nx`, secret: `${secret}\nx` };
  expect((await call()).text).toContain("did not answer");
  const planId = crypto.randomUUID();
  const form = () => call("approve_in_chat", { planId });
  expect((await form()).text).toContain("did not answer");
  for (const answer of [
    (_, response) => response.writeHead(401).end("{}"),
    (_, response) => response.writeHead(500).end("no JSON"),
    (_, response) =>
      response.writeHead(307, { location: "http://127.0.0.1:1/" }).end(),
  ] satisfies RequestListener[]) {
    const { url } = await listen(answer);
    planner = { url, token, secret };
    expect((await call()).isError).toBe(true);
    expect((await form()).isError).toBe(true);
  }
  expect(written()).not.toContain(token);
  expect(written()).not.toContain(secret);
});

test("agent.TOKEN.2: a token that is not accepted says how to get another", async () => {
  const { url } = await listen((_, response) =>
    response.writeHead(401).end("{}"),
  );
  const { call } = await connect(async () => ({
    url,
    token: "old",
    secret: "s",
  }));
  expect((await call()).text).toContain('"planner token create"');
});
