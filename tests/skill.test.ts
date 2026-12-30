import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { MAX_PROPOSED_NODES } from "../packages/schema/src/index.ts";

const read = (path: string) =>
  readFileSync(new URL(`../packages/${path}`, import.meta.url), "utf8");
const skill = read("cli/skills/visual-plan/SKILL.md");
const tools = ["mcp.ts", "agentConnection.ts"].flatMap((file) =>
  [...read(`server/src/${file}`).matchAll(/Tool\(\s*"(\w+)"/g)].map(
    (match) => match[1] ?? "",
  ),
);
const words = skill.replace(/\s+/g, " ");

test("agent.SKILL.1: the skill names every tool and asks before declaring a patch", () => {
  expect(tools.length).toBeGreaterThan(8);
  expect(words).toContain("ask the person before calling `declare_patch`");
  for (const tool of tools) expect(skill).toContain(`\`${tool}\``);
});

test("agent.SKILL.4: the shared skill needs no tool-specific commands or permission syntax", () => {
  expect(skill).not.toMatch(
    /allowed-tools:|mcp__|Bash\(|\/mcp\b|\.claude\/|\.codex\//,
  );
  expect(skill).toContain("planner init --for");
});

test("agent.SKILL.2: the skill has the size rules that the server enforces", () => {
  expect(skill).toContain(`at most ${MAX_PROPOSED_NODES} nodes`);
  expect(skill).toContain(
    "A new API, table, queue or permission always needs a plan",
  );
});

test("agent.SKILL.3: changes can be asked for in the chat, but a message approves nothing", () => {
  expect(words).toContain(
    "request in the chat is enough to send a new revision",
  );
  expect(words).toContain("An ordinary chat message never approves a plan");
});

test("agent.CONNECT.6: no guide or skill tells a person to make a token or sign in", () => {
  expect(skill).not.toMatch(/token|sign in|\.env/i);
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  expect(readme).not.toMatch(
    /token create|(make|create|put).{0,20}token|sign(s|ed)? in|--lan/i,
  );
  expect(readme).toContain("Any program on this computer");
});

test("agent.SKILL.5: the plan is shown unchanged, and the form opens only when asked for", () => {
  expect(words).toContain("call `read_plan_text` and show its text unchanged");
  expect(words).toContain(
    "Call `approve_in_chat` only when they ask to approve in the chat",
  );
});
