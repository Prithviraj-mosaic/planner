import { exec } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { PRODUCT_NAME } from "@planner/schema/product";
import { dataFolder, findRunning } from "@planner/server";
import { findCommitCheck } from "./commit.ts";
import { ask } from "./local.ts";
import { git, PROJECT_FILE, projectIn, readIfThere } from "./repository.ts";
import { type ToolFile, type ToolId, tools } from "./tools.ts";

const NAMES = {
  connection: "Connection",
  skill: "Skill",
  hook: "Hook",
  instructions: "Instructions",
};

/** Whether the planner command starts by name, and knows these hooks. */
async function findCommand(): Promise<string | null> {
  const fix = `Put a ${PRODUCT_NAME} command in a folder in your PATH, as the README shows, then open a new terminal.`;
  try {
    const { stdout } = await promisify(exec)(`${PRODUCT_NAME} hook --help`, {
      cwd: homedir(),
      timeout: 20_000,
      windowsHide: true,
    });
    return stdout.includes("opencode")
      ? null
      : `It is an older version. Update the copy of ${PRODUCT_NAME} that it starts.`;
  } catch {
    return `It was not found or does not start. ${fix}`;
  }
}

/** What is wrong with one file, or null when it is in place. */
function problemWith(one: ToolFile, id: ToolId): string | null {
  const fix = `Run "${PRODUCT_NAME} init --for ${id}".`;
  if (one.before === null) return `${one.file} is missing. ${fix}`;
  try {
    return one.edit() === one.before
      ? null
      : `${one.file} has no part for ${PRODUCT_NAME}, or one from another copy or version of it. ${fix}`;
  } catch (error) {
    return (error as Error).message;
  }
}

/** Whether a file has anything of ours, even when it needs a fix. */
function hasOurs({ part, before, edit }: ToolFile): boolean {
  // Several tools share one skill folder, so it says nothing about one tool.
  if (part === "skill" || before === null) return false;
  if (part === "instructions") return before.includes(`<!-- ${PRODUCT_NAME}:`);
  if (before.includes(PRODUCT_NAME)) return true;
  try {
    return edit() === before;
  } catch {
    return false;
  }
}

// agent.DOCTOR.1, agent.DOCTOR.2
/**
 * Says what is in place for each coding tool and how to fix the rest. It only
 * reads. It never prints the secret of the running planner.
 */
export async function doctor(
  place: string,
): Promise<{ healthy: boolean; said: string[] }> {
  const top = await git(resolve(place), "rev-parse", "--show-toplevel");
  if (!top) throw new Error(`${resolve(place)} is not in a Git repository.`);
  const root = resolve(top);
  const said: string[] = [];
  let healthy = true;
  const report = (name: string, problem: string | null, fine = "in place") => {
    if (problem) healthy = false;
    const text = (problem ?? fine).replaceAll("\n", "\n    ");
    said.push(`  ${problem ? "Fix" : "OK "}  ${name}: ${text}`);
  };

  said.push("For every tool");
  const [running, command, projectText] = await Promise.all([
    findRunning(dataFolder()),
    findCommand(),
    readIfThere(join(root, PROJECT_FILE)),
  ]);
  report(
    "Server",
    running ? null : `It is not running. Run "${PRODUCT_NAME} start".`,
    `running at ${running?.canvas}`,
  );
  report("Command", command);
  let project: string | null = null;
  try {
    if (projectText === null) {
      project = `${PROJECT_FILE} is missing. Run "${PRODUCT_NAME} init".`;
    } else {
      const known = projectIn(projectText);
      const projects = running
        ? await ask<{ id: string }[]>("GET", "/projects")
        : null;
      if (projects && !projects.some(({ id }) => id === known)) {
        project = `The running planner does not know this project. Run "${PRODUCT_NAME} init".`;
      }
    }
  } catch (error) {
    project = (error as Error).message;
  }
  report("Project", project);

  const unseen: string[] = [];
  for (const id of Object.keys(tools) as ToolId[]) {
    const tool = tools[id];
    const files = await tool.files(root);
    said.push("", tool.name);
    if (!files.some(hasOurs)) {
      said.push(
        `  Not set up. To use it, run "${PRODUCT_NAME} init --for ${id}".`,
      );
      continue;
    }
    for (const one of files) {
      const problem = problemWith(one, id);
      // A hook that someone replaced may check nothing, so that needs a fix.
      const note = problem ? null : (one.note?.() ?? null);
      const isHook = one.part === "hook";
      report(
        NAMES[one.part],
        problem ?? (isHook ? note : null),
        note ? `there, but changed. ${note}` : "in place",
      );
    }
    if (id === "other") {
      said.push("  --   Hook: there is none for these tools.");
    }
    unseen.push(`  ${tool.name}: ${tool.unseen}.`);
  }

  const { installed } = await findCommitCheck(root);
  said.push(
    "",
    "Commit check",
    installed
      ? "  OK   in place"
      : `  Not set up. It is optional. To add it, run "${PRODUCT_NAME} init --commit-check".`,
    "",
    "What this cannot see",
    ...unseen,
    "  Whether a tool that is already open has read these files. Start a new session after a change.",
    "  Files written by shell commands, which no hook checks.",
  );
  return { healthy, said };
}
