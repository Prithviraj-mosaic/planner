import { isAbsolute, resolve } from "node:path";
import { PRODUCT_NAME } from "@planner/schema/product";
import { checkEdit } from "./edit.ts";
import { decide } from "./hook.ts";

// agent.CODEX.2
// Codex can continue after a command error. The launcher must be able to
// refuse on its own, even when the planner executable has disappeared.
const command = `${PRODUCT_NAME} hook codex`;
const failure = JSON.stringify(
  decide(
    "deny",
    `Could not run ${command}. Check that ${PRODUCT_NAME} is on PATH and try again.`,
  ),
);
export const codexHook = {
  matcher: "^apply_patch$",
  hooks: [
    {
      type: "command",
      command: `${command} || echo '${failure}'`,
      // Windows sessions can use cmd or PowerShell. Use Node for the fallback
      // instead of relying on a particular shell's quoting or support for ||.
      commandWindows: `node -e "const r=require('node:child_process').spawnSync('${command}',{shell:true,stdio:'inherit',timeout:15000}); if(r.status!==0) console.log(JSON.stringify(${failure.replaceAll('"', "'")}))"`,
      timeout: 20,
    },
  ],
};

/** Read apply_patch headers only. Added text and indented context can look
 * exactly like a header. Reject unfamiliar operations before checking any file. */
function targets(command: string, cwd: string): string[] | null {
  const lines = command.trim().split(/\r?\n/);
  if (lines.shift() !== "*** Begin Patch" || lines.pop() !== "*** End Patch") {
    return null;
  }
  const paths: string[] = [];
  let operation: string | undefined;
  let mayMove = false;
  let needsBody = false;
  for (const line of lines) {
    const header = operation === "Update File" ? line.trimEnd() : line.trim();
    const match =
      /^\*\*\* (Add File|Delete File|Update File|Move to): (.+)$/.exec(header);
    if (match) {
      const [, kind, path] = match;
      if (!path || path.includes("\0") || path.includes("://")) return null;
      if (kind === "Move to") {
        if (!mayMove) return null;
        mayMove = false;
      } else {
        if (needsBody) return null;
        operation = kind;
        mayMove = operation === "Update File";
        needsBody = mayMove;
      }
      paths.push(resolve(cwd, path));
      continue;
    }
    mayMove = false;
    if (operation === "Add File" && line.startsWith("+")) continue;
    if (operation !== "Update File") return null;
    if (header === "@@" || header.startsWith("@@ ")) {
      needsBody = true;
    } else if (line === "" || /^[+ -]/.test(line)) {
      needsBody = false;
    } else if (header !== "*** End of File" || needsBody) {
      return null;
    }
  }
  return paths.length && !needsBody ? paths : null;
}

// agent.CODEX.1, agent.CODEX.2
/** Silence leaves Codex's own permissions in place. An "ask" would let the
 * edit through, so an unknown answer must also be a JSON denial. */
export async function preCodex(input: string) {
  const unreadable = decide(
    "deny",
    "Could not read this apply_patch edit. Check the patch and its file paths before retrying.",
  );
  try {
    const { cwd, tool_name, tool_input } = JSON.parse(input);
    if (
      tool_name !== "apply_patch" ||
      typeof cwd !== "string" ||
      !isAbsolute(cwd) ||
      typeof tool_input?.command !== "string"
    )
      return unreadable;
    const paths = targets(tool_input.command, cwd);
    if (!paths) return unreadable;
    const answer = await checkEdit(paths);
    return answer.state === "allowed" ? null : decide("deny", answer.reason);
  } catch {
    return unreadable;
  }
}
