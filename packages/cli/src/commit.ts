import { isAbsolute, join, relative, resolve } from "node:path";
import { PRODUCT_NAME } from "@planner/schema/product";
import { checkEdit, refusal } from "./editCheck.ts";
import { git, readIfThere } from "./repository.ts";

// agent.COMMIT.1
/** Why a commit in this folder is refused, or null when it may go on. */
export async function beforeCommit(folder: string): Promise<string | null> {
  return refusal(await checkEdit([folder]));
}

const COMMAND = `${PRODUCT_NAME} hook commit`;
/**
 * Refuses the commit too when the command itself is missing. The shell that
 * Git brings on Windows does not find .bat files, but cmd does.
 */
const LINE = `{ if command -v ${PRODUCT_NAME} >/dev/null || ! command -v cmd.exe >/dev/null; then ${COMMAND}; else cmd.exe //c "${COMMAND}"; fi; } || { echo "This commit was refused, because ${PRODUCT_NAME} did not allow it or was not found. A person can commit anyway with: git commit --no-verify. An agent must not do that on its own." >&2; exit 1; }`;
const HAS_LINE = new RegExp(`^[^#\\n]*${COMMAND}`, "m");

/** Whether one path is inside another. */
function isIn(folder: string, path: string): boolean {
  const way = relative(folder, path);
  return !way.startsWith("..") && !isAbsolute(way);
}

/** The pre-commit hook of a repository, and whether it runs our check. */
export async function findCommitCheck(root: string) {
  const [hooks, common] = await Promise.all([
    git(root, "rev-parse", "--git-path", "hooks"),
    git(root, "rev-parse", "--git-common-dir"),
  ]);
  const folder = resolve(root, hooks ?? ".git/hooks");
  const file = join(folder, "pre-commit");
  const text = await readIfThere(file);
  return {
    file,
    exists: text !== null,
    installed: HAS_LINE.test(text ?? ""),
    // Git can be set to use one folder of hooks for every repository.
    shared: !isIn(root, folder) && !isIn(resolve(root, common ?? ""), folder),
  };
}

// agent.COMMIT.2
/**
 * What to do for the commit check. A hook that is already there is not touched,
 * and neither is a folder of hooks that other repositories use too.
 */
export async function planCommitCheck(root: string) {
  const { file, exists, installed, shared } = await findCommitCheck(root);
  if (installed) return { say: `Kept     ${file}` };
  if (exists || shared) {
    const why = exists
      ? `There is already a pre-commit hook in ${file}, so it was kept.`
      : `The hooks in ${file} are used by other repositories too, so nothing was added.`;
    return {
      say: `\n${why} To add the commit check, put this line in it, before any "exit" or "exec":\n${LINE}`,
    };
  }
  return {
    file,
    text: `#!/bin/sh\n# Added by "${PRODUCT_NAME} init --commit-check". Delete this file to remove it.\n${LINE}\n`,
    say: `Added    ${file}`,
  };
}
