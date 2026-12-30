import { resolve } from "node:path";
import { checkEdit, refusal } from "./editCheck.ts";
import { filesInPatch } from "./patch.ts";

type Question = {
  folder?: unknown;
  input?: { path?: unknown; patchText?: unknown };
};

// agent.OPENCODE.1, agent.OPENCODE.2
/**
 * Decides on an edit that OpenCode is about to make, for the plugin in
 * packages/cli/opencode/planner.js. It refuses whenever the answer is not
 * known.
 */
export async function beforeTool(
  text: string,
): Promise<{ allowed: boolean; reason: string }> {
  let question: Question | null = null;
  try {
    question = JSON.parse(text);
  } catch {
    // Refused below, like an edit that names no file.
  }
  const { path, patchText } = question?.input ?? {};
  let files: string[] | null = null;
  if (typeof patchText === "string") files = filesInPatch(patchText);
  else if (typeof path === "string" && path) files = [path];
  if (!files || typeof question?.folder !== "string") {
    return {
      allowed: false,
      reason:
        "The edit could not be read, so it is not known which files it changes.",
    };
  }
  const { folder } = question;
  const reason = refusal(
    await checkEdit(files.map((file) => resolve(folder, file))),
  );
  return { allowed: reason === null, reason: reason ?? "" };
}
