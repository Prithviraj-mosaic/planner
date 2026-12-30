import { resolve } from "node:path";
import { checkEdit } from "./edit.ts";

type ToolCall = {
  cwd?: string;
  tool_input?: { file_path?: string; notebook_path?: string };
};

export const decide = (permissionDecision: "deny" | "ask", reason: string) => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision,
    permissionDecisionReason: reason,
  },
});

// agent.HOOK.1
/**
 * Decides on an edit that Claude Code is about to make. Null means there is no
 * objection. It never says "allow", because that would skip the questions
 * Claude Code asks on its own. When it cannot know, the person decides.
 */
export async function preEdit(input: string) {
  const ask = (why: string) =>
    decide(
      "ask",
      `${why} So it is not known whether this edit has an approved plan. Allow it anyway?`,
    );
  try {
    const { tool_input, cwd }: ToolCall = JSON.parse(input);
    const path = tool_input?.file_path ?? tool_input?.notebook_path ?? cwd;
    if (!path) return ask("The edit names no file.");
    const answer = await checkEdit([resolve(cwd ?? ".", path)], "ignore");
    if (answer.state === "unknown") return ask(answer.reason);
    return answer.state === "refused" ? decide("deny", answer.reason) : null;
  } catch {
    return ask("Could not read the edit.");
  }
}
