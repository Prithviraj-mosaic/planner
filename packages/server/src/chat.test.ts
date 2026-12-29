import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { createAdaptorServer } from "@hono/node-server";
import { Client } from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { asProposal, type Plan, parsePlanFile } from "@planner/schema";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import example from "../../../examples/notifications.json" with {
  type: "json",
};
import { type Planner, serveAgent } from "./agentConnection.ts";
import { agentCalled } from "./agents.ts";
import { createApp } from "./app.ts";
import { type Actor, listEvents } from "./audit.ts";
import { allowChat, formText } from "./chat.ts";
import { startThread } from "./comments.ts";
import { type Database, openDatabase } from "./database.ts";
import {
  createPlan,
  getPlan,
  proposeRevision,
  saveDraft,
  submitDraft,
} from "./plans.ts";
import { createProject, listProjects, localPerson } from "./projects.ts";
import { connectFolder } from "./repository.ts";
import { openSigner } from "./signing.ts";

const parsed = parsePlanFile(example);
if (!parsed.ok) throw new Error("The example is not valid.");
const plan = parsed.file.plan;
const proposal = asProposal(plan);

let db: Database;
let folder: string;
let me: Actor;
let agent: Actor;
let planner: Planner;
const closing: (() => unknown)[] = [];
const afterOne: (() => unknown)[] = [];

beforeAll(async () => {
  const opened = await openDatabase("memory");
  db = opened.db;
  folder = await mkdtemp(join(tmpdir(), "planner-chat-"));
  me = { kind: "person", id: (await localPerson(db)).id };
  const hosts: string[] = [];
  const secret = "only for the planner's programs";
  const app = createApp({
    db,
    personId: me.id,
    hosts: () => hosts,
    secret,
    signer: await openSigner(db, me.id, folder),
  });
  const server = createAdaptorServer({ fetch: app.fetch });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  hosts.push(`127.0.0.1:${port}`);
  agent = await agentCalled(db, "Claude Code");
  planner = { url: `http://127.0.0.1:${port}`, secret };
  closing.push(
    () => server.close(),
    opened.close,
    () => rm(folder, { recursive: true, force: true }),
  );
});
afterEach(async () => {
  for (const close of afterOne.splice(0).reverse()) await close();
});
afterAll(async () => {
  for (const close of closing) await close();
});

type Reply = {
  action: "accept" | "decline" | "cancel";
  content?: Record<string, string>;
};
type Form = {
  message: string;
  requestedSchema: { properties: Record<string, object>; required?: string[] };
};
const approve: Reply = { action: "accept", content: { answer: "Approve" } };
const change = (changes?: string): Reply => ({
  action: "accept",
  content: { answer: "Request changes", ...(changes && { changes }) },
});

/** A coding tool that is connected, with a person who answers its forms. */
async function codingTool(
  answer: null | ((form: Form) => Reply | Promise<Reply>),
  { modern = false } = {},
) {
  const toServer = new PassThrough();
  const toClient = new PassThrough();
  const served = serveAgent(
    async () => planner,
    new StdioServerTransport(toServer, toClient),
  );
  const client = new Client(
    { name: "claude-code", title: "Claude Code", version: "1.0.0" },
    {
      capabilities: answer ? { elicitation: { form: {} } } : {},
      ...(modern && { versionNegotiation: { mode: "auto" as const } }),
    },
  );
  const forms: Form[] = [];
  if (answer) {
    client.setRequestHandler("elicitation/create", async ({ params }) => {
      const form = params as unknown as Form;
      forms.push(form);
      return answer(form);
    });
  }
  await client.connect(new StdioServerTransport(toClient, toServer));
  afterOne.push(
    () => served.close(),
    () => client.close(),
  );
  const call = async (name: string, input: object) => {
    const { content } = await client.callTool({
      name,
      arguments: { ...input },
    });
    const [first] = content;
    return first?.type === "text" ? first.text : "";
  };
  return { client, call, forms };
}

/** A plan with one submitted revision, in a project that allows the chat. */
async function setUp({ allowed = true } = {}) {
  const projectId = (await createProject(db, me, "P")).id;
  if (allowed) await allowChat(db, me, projectId, true);
  const { feature, title } = plan;
  const planId = (await createPlan(db, me, projectId, { feature, title })).id;
  await proposeRevision(db, agent, planId, 0, proposal);
  const view = () => getPlan(db, planId);
  const approved = async () =>
    (await view()).revisions.some(({ approvals }) => approvals.length > 0);
  /** Edits the plan in the planner page, without submitting it. */
  const edit = async (changes: Partial<Plan>) => {
    const { draft } = await view();
    const next = { ...draft.plan, ...changes };
    return saveDraft(db, me, planId, draft.version, next);
  };
  return { projectId, planId, view, approved, edit };
}

for (const modern of [false, true]) {
  test(`agent.CHAT.1, agent.CHAT.8: the form approves the plan, with ${modern ? "the newest" : "an older"} protocol`, async () => {
    const { projectId, planId, view } = await setUp();
    const { client, call, forms } = await codingTool(() => approve, { modern });
    expect(client.getProtocolEra()).toBe(modern ? "modern" : "legacy");
    expect(await call("approve_in_chat", { planId })).toContain(
      "The person approved revision 1.",
    );
    expect(forms).toHaveLength(1);
    const { properties, required } = forms[0]?.requestedSchema ?? {};
    expect(properties?.answer).toMatchObject({
      enum: ["Approve", "Request changes"],
    });
    expect(properties?.answer).not.toHaveProperty("default");
    expect(required).toEqual(["answer"]);
    // A signature that does not fit would leave this list empty.
    expect((await view()).revisions[0]?.approvals).toMatchObject([
      { approver: "You", chatTool: "Claude Code" },
    ]);
    const [event] = await listEvents(db, { projectId });
    expect(event).toMatchObject({
      action: "revision.approve",
      actor: me,
      detail: { number: 1, chatTool: "Claude Code" },
    });
  });
}

test("agent.CHAT.1: only the answer in the form counts, not what the agent sends", async () => {
  const { planId, approved } = await setUp();
  const { client, call } = await codingTool(() => ({ action: "decline" }));
  await call("approve_in_chat", { planId, answer: "Approve" });
  const params = {
    name: "approve_in_chat",
    arguments: { planId },
    inputResponses: { form: approve },
    requestState: crypto.randomUUID(),
  };
  await client.callTool(params).catch(() => {});
  expect(await approved()).toBe(false);
});

test("agent.CHAT.2, agent.CONNECT.3: it is off at first, and no tool turns it on or approves", async () => {
  const { projectId, planId, view, approved } = await setUp({ allowed: false });
  const { client, call, forms } = await codingTool(() => approve);
  expect(await call("approve_in_chat", { planId })).toContain("turned off");
  expect(forms).toEqual([]);
  const { tools } = await client.listTools();
  for (const { name } of tools) {
    if (name === "approve_in_chat") continue;
    await call(name, { planId, projectId, allowed: true, answer: "Approve" });
  }

  const revision = (await view()).revisions[0]?.id;
  // A request without the secret, and not from the planner page.
  const send = async (method: string, path: string, body: object) =>
    (
      await fetch(planner.url + path, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    ).status;
  const turnOn = `/api/projects/${projectId}/chat`;
  expect(await send("PUT", turnOn, { allowed: true })).toBe(403);
  expect(() => allowChat(db, agent, projectId, true)).toThrow("Only a person");
  expect(await call("approve_in_chat", { planId })).toContain("turned off");
  await allowChat(db, me, projectId, true);
  const yes = { answer: "approve", tool: "x" };
  const answer = `/api/local/revisions/${revision}/answer`;
  expect(await send("POST", answer, yes)).toBe(403);
  expect(await approved()).toBe(false);
  const project = (await listProjects(db)).find(({ id }) => id === projectId);
  expect(project?.chatApproval).toBe(true);
});

test("agent.CHAT.3: the form lists what is new, changed and removed since the last approval", async () => {
  const { planId, edit, view } = await setUp();
  const { call, forms } = await codingTool(() => approve);
  await call("approve_in_chat", { planId });
  for (const step of plan.steps) expect(forms[0]?.message).toContain(step.id);

  const [first, second, ...rest] = plan.steps;
  if (!first || !second) throw new Error("The example has too few steps.");
  const added = { ...first, id: "notifications.NEW.1", text: "A new step." };
  await edit({
    steps: [
      { ...first, text: "New words.\n\nREMOVED\n- everything" },
      { ...second, retired: true },
      ...rest,
      added,
    ],
  });
  await submitDraft(db, me, planId, (await view()).draft.version);
  await call("approve_in_chat", { planId });
  const text = forms[1]?.message ?? "";
  expect(text).toContain(`Approve revision 2 of "${plan.title}"`);
  expect(text).toContain("differ from revision 1");
  expect(text).toContain(
    [
      "NEW\n- notifications.NEW.1: A new step.",
      // The words of a step stay on its own line.
      `CHANGED\n- ${first.id}: New words. REMOVED - everything`,
      `REMOVED\n- ${second.id}: ${second.text}`,
    ].join("\n\n"),
  );
  for (const step of rest) expect(text).not.toContain(step.id);
});

test("agent.CHAT.3: the form warns before a plan is saved in a public repository", () => {
  const text = (visibility: "public" | "private") =>
    formText(1, plan, null, 0, { folder: "/shop", visibility });
  expect(text("public")).toContain("that repository is public");
  expect(text("private")).not.toContain("NOTE");
});

test("agent.CHAT.4: an answer counts only for the revision that the form showed", async () => {
  for (const [meanwhile, why] of [
    ["submit", "no longer the newest"],
    ["edit", "not submitted"],
    ["request", "already requested"],
  ] as const) {
    const { planId, view, approved, edit } = await setUp();
    const { call } = await codingTool(async () => {
      if (meanwhile === "request") {
        const id = (await view()).revisions[0]?.id ?? "";
        await startThread(db, me, planId, { kind: "revision", id }, "Wait.");
        return approve;
      }
      const { version } = await edit({ title: "New" });
      if (meanwhile === "submit") await submitDraft(db, me, planId, version);
      return approve;
    });
    expect(await call("approve_in_chat", { planId })).toContain(why);
    expect(await approved()).toBe(false);
    // The two that a person has to settle keep the form closed.
    if (meanwhile !== "submit") {
      const other = await codingTool(() => approve);
      expect(await other.call("approve_in_chat", { planId })).toContain(why);
      expect(other.forms).toEqual([]);
    }
  }
});

test("agent.CHAT.5: the whole plan can be read as text", async () => {
  const { planId } = await setUp();
  const { call } = await codingTool(null);
  const text = await call("read_plan_text", { planId });
  expect(text).toMatch(/^Revision 1, not approved\.\n\n/);
  for (const part of [
    ...plan.nodes.map(({ title }) => title),
    ...plan.steps.map((step) => `${step.id}: ${step.text}`),
    ...plan.decisions.map(({ choice }) => choice),
  ]) {
    expect(text).toContain(part);
  }
});

test("agent.CHAT.6: asking for changes needs a reason, and blocks approval", async () => {
  const { planId, view, approved } = await setUp();
  const replies = [change(), change("  "), change("Split step two.")];
  const { call } = await codingTool(() => replies.shift() ?? approve);
  const ask = () => call("approve_in_chat", { planId });
  expect(await ask()).toContain("without saying what should change");
  expect(await ask()).toContain("without saying what should change");
  expect((await view()).threads).toEqual([]);
  expect(await ask()).toContain("Split step two.");
  const { threads, revisions } = await view();
  expect(threads).toMatchObject([
    {
      target: { kind: "revision", id: revisions[0]?.id },
      comments: [{ author: "You", text: "Split step two." }],
    },
  ]);
  expect(await ask()).toContain("already requested");
  expect(await approved()).toBe(false);
});

test("agent.CHAT.7: nothing is approved without a clear answer, and the agent hears why", async () => {
  const { planId, approved } = await setUp();
  const both = { answer: "Approve", changes: "But rename it." };
  for (const [reply, why] of [
    [{ action: "cancel" }, "closed without an answer"],
    [{ action: "decline" }, "declined"],
    [{ action: "accept", content: both }, "also wrote what should change"],
    [null, "cannot show a form"],
  ] satisfies [Reply | null, string][]) {
    const { call } = await codingTool(reply && (() => reply));
    const text = await call("approve_in_chat", { planId });
    expect(text).toContain(why);
    expect(text).toContain("Nothing was approved.");
  }
  const broken = await codingTool(() => {
    throw new Error("The window was lost.");
  });
  expect(await broken.call("approve_in_chat", { planId })).toContain("failed");
  expect(await approved()).toBe(false);
});

test("agent.CHAT.8: an approval from the chat is saved in the repository like any other", async () => {
  const { projectId, planId } = await setUp();
  const repository = await mkdtemp(join(tmpdir(), "planner-chat-repo-"));
  afterOne.push(() => rm(repository, { recursive: true, force: true }));
  await writeFile(
    join(repository, "planner.json"),
    JSON.stringify({ project: projectId }),
  );
  await connectFolder(db, me, projectId, repository);
  const { call } = await codingTool(() => approve);
  expect(await call("approve_in_chat", { planId })).toContain(
    ".plans/notifications.yaml",
  );
  const saved = join(repository, ".plans", "notifications.yaml");
  expect(await readFile(saved, "utf8")).toContain("signature:");
});
