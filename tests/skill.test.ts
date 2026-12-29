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

test("agent.SKILL.1: the skill names every tool, and asks first only for a patch", () => {
  expect(tools.length).toBeGreaterThan(8);
  const allowed = [...skill.matchAll(/mcp__planner__(\w+)/g)].map(
    (match) => match[1],
  );
  expect(allowed.sort()).toEqual(
    tools.filter((tool) => tool !== "declare_patch").sort(),
  );
  for (const tool of tools) expect(skill).toContain(`\`${tool}\``);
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

test("agent.SKILL.5: the plan is shown unchanged, and the form opens only when asked for", () => {
  expect(words).toContain("call `read_plan_text` and show its text unchanged");
  expect(words).toContain(
    "Call `approve_in_chat` only when they ask to approve in the chat",
  );
});
