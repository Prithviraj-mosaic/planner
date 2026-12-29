import { type ChildProcess, execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";

const bin = fileURLToPath(new URL("./bin.ts", import.meta.url));
let folder: string;
let server: ChildProcess;
let printed = "";
let env: NodeJS.ProcessEnv;

const startArgs = ["start", "--port", "0", "--canvas-at", "127.0.0.1:5173"];
const run = (...args: string[]) =>
  promisify(execFile)(process.execPath, [bin, ...args], { env });

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "planner-cli-"));
  env = { ...process.env, PLANNER_DATA_DIR: folder };
  server = spawn(process.execPath, [bin, ...startArgs], { env });
  await new Promise<void>((resolve, reject) => {
    server.stdout?.on("data", (data) => {
      printed += data;
      if (printed.includes("Ctrl+C")) resolve();
    });
    server.once("exit", () => reject(new Error(`It stopped: ${printed}`)));
  });
});
afterAll(async () => {
  const stopped = new Promise((resolve) => server.once("exit", resolve));
  server.kill();
  await stopped;
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});

const linkIn = (text: string) =>
  text.match(/http:\/\/127\.0\.0\.1:5173\/sign-in#([\w-]{43})\s/)?.[1];

test("auth.PERSON.1: start prints a link, and a second start prints a new one", async () => {
  const first = linkIn(printed);
  expect(first).toBeDefined();
  const { stdout } = await run(...startArgs);
  expect(stdout).toContain("already running at http://127.0.0.1:");
  expect(linkIn(stdout)).toBeDefined();
  expect(linkIn(stdout)).not.toBe(first);
});

test("agent.INIT.1, agent.HOOK.1: a new repository starts without edits allowed", async () => {
  const repository = join(folder, "shop");
  await promisify(execFile)("git", ["init", "-q", repository]);
  const { stdout } = await run("init", repository);
  expect(stdout).toContain("Added    planner.json");
  const settings = JSON.parse(
    await readFile(join(repository, ".claude", "settings.local.json"), "utf8"),
  );
  const { command, args } = settings.hooks.PreToolUse[0].hooks[0];
  const hook = promisify(execFile)(command, args, { env });
  const path = join(repository, "a.ts");
  hook.child.stdin?.end(JSON.stringify({ tool_input: { file_path: path } }));
  const answer = JSON.parse((await hook).stdout).hookSpecificOutput;
  expect(answer.permissionDecision).toBe("deny");
  expect(answer.permissionDecisionReason).toContain("no approved plan");
});

test("agent.TOKEN.1: Claude Code can sign in with the token from .env", async () => {
  const { stdout } = await run("token", "create", "From a file");
  const repository = join(folder, "with-env");
  await mkdir(repository);
  await writeFile(join(repository, ".env"), `PLANNER_TOKEN=${stdout.trim()}\n`);
  const url = `${printed.match(/running at (\S+)/)?.[1]}/mcp`;
  const helper = await promisify(execFile)(
    process.execPath,
    [bin, "hook", "mcp-headers"],
    { cwd: repository, env: { ...env, CLAUDE_CODE_MCP_SERVER_URL: url } },
  );
  const response = await fetch(url, {
    method: "POST",
    headers: {
      ...JSON.parse(helper.stdout),
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("get_plan");
});

test("agent.TOKEN.2, agent.CODEX.4, agent.OPENCODE.3: a tool connects with a token that is only in .env, and never sees it", async () => {
  const token = (await run("token", "create", "Connection")).stdout.trim();
  const repository = join(folder, "with-connection");
  await mkdir(repository);
  await writeFile(join(repository, ".env"), `PLANNER_TOKEN=${token}\n`);
  const { PLANNER_TOKEN: _, CLAUDE_PROJECT_DIR: __, ...clean } = env;
  const connection = spawn(process.execPath, [bin, "mcp"], {
    cwd: repository,
    env: clean,
  });
  let output = "";
  connection.stderr.on("data", (data) => {
    output += data;
  });
  const waiting = new Map<number, (answer: unknown) => void>();
  createInterface(connection.stdout).on("line", (line) => {
    output += line;
    const { id, result } = JSON.parse(line);
    waiting.get(id)?.(result);
  });
  const send = (message: object) =>
    connection.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`,
    );
  const request = (id: number, method: string, params: object) =>
    new Promise<unknown>((resolve) => {
      waiting.set(id, resolve);
      send({ id, method, params });
    });
  await request(1, "initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });
  send({ method: "notifications/initialized" });
  const answer = await request(2, "tools/call", {
    name: "search_plans",
    arguments: { query: "" },
  });
  expect(answer).toMatchObject({
    content: [{ text: expect.stringContaining('"plans"') }],
  });
  expect(output).not.toContain(token);
  expect(connection.spawnargs.join(" ")).not.toContain(token);
  // It ends by itself when the coding tool goes away.
  const ended = new Promise((resolve) => connection.once("exit", resolve));
  connection.stdin.end();
  expect(await ended).toBe(0);
});

test("backup.DATA.1: a running server is backed up, and the key only when asked", async () => {
  const read = (...path: string[]) => readFile(join(folder, ...path), "utf8");
  const plain = join(folder, "plain.json");
  expect((await run("backup", plain)).stdout).toContain("key is not in it");
  expect(await read("plain.json")).not.toContain("PRIVATE KEY");
  await expect(run("backup", plain)).rejects.toThrow("already exists");
  await expect(run("restore", plain)).rejects.toThrow("already has data");

  const whole = join(folder, "whole.json");
  await run("backup", whole, "--include-key");
  await promisify(execFile)(process.execPath, [bin, "restore", whole], {
    env: { ...env, PLANNER_DATA_DIR: join(folder, "restored") },
  });
  expect(await read("restored", "signing-key.pem")).toBe(
    await read("signing-key.pem"),
  );
});

test("auth.AGENT.1: a token is created, listed and revoked", async () => {
  const url = printed.match(/running at (\S+)/)?.[1];
  const { stdout } = await run("token", "create", "Claude Code");
  const token = stdout.trim();
  expect(token).toMatch(/^planner_[\w-]{43}$/);
  const status = async () =>
    (
      await fetch(`${url}/api/projects`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).status;
  expect(await status()).toBe(200);
  const list = (await run("token", "list")).stdout;
  expect(list).toContain("Claude Code  (active");
  expect(list).not.toContain(token);
  const [, id = ""] = list.match(/^(\S+) {2}Claude Code/m) ?? [];
  await run("token", "revoke", id);
  expect(await status()).toBe(401);
  await expect(run("token", "revoke", "nonsense")).rejects.toThrow("not found");
});
