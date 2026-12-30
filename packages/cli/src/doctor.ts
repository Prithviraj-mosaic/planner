import { access, constants, stat } from "node:fs/promises";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { PRODUCT_NAME } from "@planner/schema/product";
import { codexHook } from "./codex.ts";
import { withCodexServer } from "./codexConfig.ts";
import { findPlanner } from "./connection.ts";
import {
  bundledSkill,
  claudeHook,
  connection,
  readSetting,
  selectTools,
  sharedSkill,
  type Tool,
  toolFiles,
} from "./init.ts";
import { git, PROJECT_FILE, projectIn } from "./repository.ts";

type State = "OK" | "Missing" | "Check" | "Custom";

/** Inspect the current PATH without running any of the commands on it. */
async function onPath() {
  const extensions =
    process.platform === "win32"
      ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";")
      : [""];
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of extensions) {
      const path = join(dir, PRODUCT_NAME + ext);
      try {
        await access(path, constants.X_OK);
        if ((await stat(path)).isFile()) return true;
      } catch {
        // Try the next directory.
      }
    }
  }
  return false;
}

function checkConnection(tool: Tool, text: string): State {
  if (tool === "codex")
    return withCodexServer(text) === text ? "OK" : "Missing";
  const server = JSON.parse(text).mcpServers?.[PRODUCT_NAME];
  if (server === undefined) return "Missing";
  return server?.command === connection.command &&
    isDeepStrictEqual(server.args, connection.args) &&
    (server.type === undefined || server.type === connection.type) &&
    server.enabled !== false
    ? "OK"
    : "Check";
}

function checkHook(tool: Tool, text: string): State {
  const config = JSON.parse(text);
  if (config.disableAllHooks === true) return "Check";
  const groups = config.hooks?.PreToolUse;
  if (groups === undefined) return "Missing";
  if (!Array.isArray(groups)) return "Check";
  const expected = tool === "codex" ? codexHook : claudeHook;
  let found = false;
  let sameMatcher = false;
  for (const group of groups) {
    if (!Array.isArray(group?.hooks)) return "Check";
    if (group.matcher === expected.matcher) sameMatcher = true;
    for (const handler of group.hooks) {
      const ours =
        tool === "codex"
          ? handler.command?.includes(`${PRODUCT_NAME} hook codex`) ||
            handler.commandWindows?.includes(`${PRODUCT_NAME} hook codex`)
          : handler.args?.includes("pre-edit");
      if (!ours) continue;
      if (
        group.matcher !== expected.matcher ||
        !isDeepStrictEqual(handler, expected.hooks[0]) ||
        found
      )
        return "Check";
      found = true;
    }
  }
  if (found) return "OK";
  return sameMatcher ? "Check" : "Missing";
}

function checkSkill(text: string, bundled: string): State {
  const plain = text.replaceAll("\r\n", "\n");
  if (plain === bundled.replaceAll("\r\n", "\n")) return "OK";
  if (sharedSkill(text, bundled) !== text) return "Check";
  // A person can keep their own instructions. Do not claim to validate them.
  const end = plain.indexOf("\n---\n");
  const metadata = plain.slice(0, end);
  return plain.startsWith("---\n") &&
    end > 0 &&
    plain.slice(end + 5).trim() &&
    /^name:[ \t]*visual-plan[ \t]*$/m.test(metadata) &&
    /^description:[ \t]*\S/m.test(metadata)
    ? "Custom"
    : "Check";
}

// agent.DOCTOR.2
/** No exceptions, config values or server messages go into the report.
 * Any of them could contain credentials. Never run a configured hook. */
async function inspect(
  root: string,
  file: string,
  check: (text: string) => State,
): Promise<State> {
  try {
    const text = await readSetting(root, file, "doctor");
    return text === null ? "Missing" : check(text);
  } catch {
    return "Check";
  }
}

async function checkProject(
  root: string,
  running: Awaited<ReturnType<typeof findPlanner>> | null,
  fix: string,
): Promise<[State, string]> {
  let id: string;
  try {
    const text = await readSetting(root, PROJECT_FILE, "doctor");
    if (text === null) return ["Missing", `${PROJECT_FILE}. ${fix}`];
    id = projectIn(text);
  } catch {
    return [
      "Check",
      `${PROJECT_FILE}. Check its permissions, JSON and project ID.`,
    ];
  }
  if (!running)
    return [
      "OK",
      `${PROJECT_FILE} found. Server registration was not checked.`,
    ];
  const get = (path: string) =>
    fetch(`${running.url}/api/local/projects${path}`, {
      headers: { "x-planner-secret": running.secret },
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
  try {
    const response = await get(`/${id}/folder`);
    // Older servers also return 404 for an unknown route. Confirm the
    // project is absent before suggesting that the user reconnect it.
    if (response.status === 404) {
      const list = await get("");
      const projects = list.ok ? await list.json() : null;
      if (Array.isArray(projects)) {
        if (!projects.some((project) => project?.id === id))
          return ["Check", `Project not found on this server. ${fix}`];
        return [
          "Check",
          "Project found. Restart the server with this version to check its folder.",
        ];
      }
    }
    if (response.ok) {
      const { folder } = (await response.json()) as { folder: unknown };
      if (folder === null)
        return ["Check", `Project has no connected folder. ${fix}`];
      if (typeof folder === "string" && isAbsolute(folder)) {
        return resolve(folder) === root
          ? ["OK", `${PROJECT_FILE} matches this folder on the server.`]
          : ["Check", `Project is connected to a different folder. ${fix}`];
      }
    }
  } catch {
    // A server can stop after the health check.
  }
  return [
    "Check",
    "Could not verify the project. Restart the server with this version and retry.",
  ];
}

// agent.DOCTOR.1, agent.DOCTOR.2
/** Check installed tools by default. An explicit selection requires each one. */
export async function doctor(place: string, tools?: string) {
  const selected = selectTools(tools ?? "claude,codex");
  const top = await git(resolve(place), "rev-parse", "--show-toplevel");
  const lines: string[] = [];
  let ok = true;
  function report(state: State, message: string) {
    if (state === "Missing" || state === "Check") ok = false;
    lines.push(`  ${state.padEnd(8)} ${message}`);
  }

  const running = await findPlanner().catch(() => null);
  if (running) report("OK", "Server answered on this computer.");
  else report("Check", `Server unavailable. Run "${PRODUCT_NAME} start".`);
  if (await onPath()) report("OK", `Command ${PRODUCT_NAME} found on PATH.`);
  else
    report(
      "Missing",
      `Command ${PRODUCT_NAME}. Add it to PATH and reopen your coding tool.`,
    );
  if (!top) {
    report("Check", "Open a Git repository or pass its folder.");
    return { ok, lines };
  }
  const root = resolve(top);
  if (!(await git(root, "symbolic-ref", "--short", "-q", "HEAD"))) {
    report(
      "Check",
      "No Git branch is checked out. Switch to a branch before planning edits.",
    );
  }
  const bundled = await bundledSkill();
  const results = [];
  for (const tool of selected) {
    const files = toolFiles[tool];
    const checks = [
      {
        name: "MCP connection",
        file: files.connection,
        help: `Check that the server is enabled and runs "${PRODUCT_NAME} mcp".`,
        state: await inspect(root, files.connection, (text) =>
          checkConnection(tool, text),
        ),
      },
      {
        name: "Planning skill",
        file: files.skill,
        help: "Check the skill header or move the file aside to reinstall it.",
        state: await inspect(root, files.skill, (text) =>
          checkSkill(text, bundled),
        ),
      },
      {
        name: "Edit hook",
        file: files.hook,
        help:
          tool === "codex"
            ? `Compare PreToolUse with "${PRODUCT_NAME} hook codex --config".`
            : "Check PreToolUse and the paths to Node and the planner.",
        state: await inspect(root, files.hook, (text) => checkHook(tool, text)),
      },
    ];
    results.push({
      tool,
      checks,
      detected: checks.some((check) => check.state !== "Missing"),
    });
  }
  const detected = results.filter((result) => result.detected);
  const targets = tools ? [...selected] : detected.map((r) => r.tool);
  const fix = targets.length
    ? `To connect this folder, run "${PRODUCT_NAME} init --for ${targets.join(",")}".`
    : "Choose a tool below and run its setup command.";
  report(...(await checkProject(root, running, fix)));

  for (const { tool, checks, detected: present } of results) {
    const name = toolFiles[tool].name;
    const init = `${PRODUCT_NAME} init --for ${tool}`;
    lines.push("", name);
    if (!tools && detected.length && !present) {
      lines.push(`  Optional  No setup found. To add it, run "${init}".`);
      continue;
    }
    for (const { state, name, file, help } of checks) {
      report(state, `${name}  ${file}`);
      if (state === "Check") lines.push(`           ${help}`);
    }
    if (checks.some((c) => c.state === "Custom"))
      lines.push(
        "  Review the customized skill. Its instructions were not checked.",
      );
    if (checks.some((c) => c.state === "Missing" || c.state === "Check")) {
      lines.push(`  Review the flagged files and run "${init}".`);
    }
    if (tool === "codex") {
      lines.push(
        "  Cannot verify Codex trust. Review the project, then the apply_patch hook in /hooks. Both need trust.",
      );
    }
  }
  lines.push(
    "",
    "Check /mcp inside your coding tool to confirm it loaded the connection.",
  );
  return { ok, lines };
}
