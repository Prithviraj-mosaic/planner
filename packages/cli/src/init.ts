import { createHash } from "node:crypto";
import {
  access,
  constants,
  lstat,
  mkdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { PRODUCT_NAME } from "@planner/schema/product";
import { dataFolder, findRunning } from "@planner/server";
import { codexHook } from "./codex.ts";
import { codexConnection, withCodexServer } from "./codexConfig.ts";
import { ask } from "./local.ts";
import { git, PROJECT_FILE, projectIn, readIfThere } from "./repository.ts";

type Project = { id: string; name: string };
type Json = Record<string, unknown>;

// agent.SKILL.1, agent.SKILL.2, agent.SKILL.3, agent.SKILL.5
// The rules are in this file, and tests/skill.test.ts proves them.
const SKILL = "visual-plan/SKILL.md";
const bin = fileURLToPath(new URL("./bin.ts", import.meta.url));

/** Both init and doctor use the same destinations and tool selection. */
export const toolFiles = {
  claude: {
    name: "Claude Code",
    connection: ".mcp.json",
    hook: ".claude/settings.local.json",
    skill: `.claude/skills/${SKILL}`,
  },
  codex: {
    name: "Codex",
    connection: ".codex/config.toml",
    hook: ".codex/hooks.json",
    skill: `.agents/skills/${SKILL}`,
  },
};
export type Tool = keyof typeof toolFiles;

export function selectTools(tools: string) {
  const selected = new Set<Tool>();
  for (const tool of tools.split(",").map((name) => name.trim())) {
    if (tool !== "claude" && tool !== "codex") {
      throw new Error("Use --for claude, --for codex or --for claude,codex.");
    }
    selected.add(tool);
  }
  return selected;
}

export const bundledSkill = () =>
  readFile(new URL(`../skills/${SKILL}`, import.meta.url), "utf8");

/** Says whether an object from someone else's file can be added to. */
function part(owner: Json, key: string, file: string): Json {
  const value = owner[key] === undefined ? {} : owner[key];
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`"${key}" in ${file} is not an object.`);
  }
  return value as Json;
}

/** Changes a JSON file and leaves everything else in it as it was. */
function editJson(
  text: string | null,
  file: string,
  edit: (json: Json) => Json,
) {
  let json: Json;
  try {
    json = part({ file: JSON.parse(text ?? "{}") }, "file", file);
  } catch {
    throw new Error(`${file} is not valid JSON.`);
  }
  const next = edit(json);
  if (JSON.stringify(next) === JSON.stringify(json)) return text;
  const indent = text?.match(/^[ \t]+(?=")/m)?.[0] ?? "  ";
  const result = `${JSON.stringify(next, null, indent)}\n`;
  return text?.includes("\r\n") ? result.replaceAll("\n", "\r\n") : result;
}

/** The command that finds the planner. It holds no path of this computer. */
export const connection = {
  type: "stdio",
  command: PRODUCT_NAME,
  args: ["mcp"],
};

/**
 * Whether a connection is exactly as this program wrote it before, when agents
 * still needed a token.
 */
function isEarlier(server: Json): boolean {
  const { type, url, headers, headersHelper, ...rest } = server;
  const helper = `${PRODUCT_NAME} hook mcp-headers || echo {}`;
  const variable = `\${${PRODUCT_NAME.toUpperCase()}_TOKEN}`;
  return (
    type === "http" &&
    /^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(String(url)) &&
    isDeepStrictEqual(headers, { Authorization: `Bearer ${variable}` }) &&
    (headersHelper === undefined || headersHelper === helper) &&
    Object.keys(rest).length === 0
  );
}

// agent.TOKEN.4
/** Adds the connection, or replaces the one this program made earlier. */
const withServer = (file: string) => (json: Json) => {
  const servers = part(json, "mcpServers", file);
  const old = servers[PRODUCT_NAME];
  if (old !== undefined && !isEarlier(part(servers, PRODUCT_NAME, file))) {
    return json;
  }
  return { ...json, mcpServers: { ...servers, [PRODUCT_NAME]: connection } };
};

export const claudeHook = {
  matcher: "Edit|Write|NotebookEdit",
  hooks: [
    {
      type: "command",
      command: process.execPath,
      args: [bin, "hook", "pre-edit"],
      timeout: 30,
      onFailure: "block",
    },
  ],
};

/** Keep every unrelated hook, including others with the same matcher. */
function withHook(json: Json, file: string, codex: boolean) {
  const hooks = part(json, "hooks", file);
  const groups = hooks.PreToolUse === undefined ? [] : hooks.PreToolUse;
  if (!Array.isArray(groups)) throw new Error("PreToolUse must be a list.");
  const wanted = codex ? codexHook : claudeHook;
  const next = [...groups];
  let found = false;
  for (const [index, group] of groups.entries()) {
    if (!Array.isArray(group?.hooks))
      throw new Error("Expected a list of hooks.");
    for (const [at, hook] of group.hooks.entries()) {
      if (!hook || typeof hook !== "object" || Array.isArray(hook))
        throw new Error("Invalid hook.");
      if (codex) {
        const ours = `${PRODUCT_NAME} hook codex`;
        if (
          !hook.command?.includes(ours) &&
          !hook.commandWindows?.includes(ours)
        )
          continue;
        if (
          group.matcher !== wanted.matcher ||
          !isDeepStrictEqual(hook, codexHook.hooks[0])
        ) {
          throw new Error("A different planner hook is already configured.");
        }
      } else {
        if (
          group.matcher !== claudeHook.matcher ||
          !Array.isArray(hook.args) ||
          hook.args.length !== 3 ||
          typeof hook.args[0] !== "string" ||
          !hook.args[0].endsWith("bin.ts") ||
          hook.args.slice(-2).join(" ") !== "hook pre-edit"
        )
          continue;
        // The original hook uses absolute paths. Fix them if planner moved.
        next[index] = {
          ...group,
          hooks: next[index].hooks.with(at, {
            ...hook,
            ...claudeHook.hooks[0],
          }),
        };
      }
      found = true;
    }
  }
  if (!found) next.push(wanted);
  return { ...json, hooks: { ...hooks, PreToolUse: next } };
}

/** Finds the project of a repository, or makes one. */
async function findProject(
  known: string | null,
  folder: string,
  wanted?: string,
) {
  if (known && !(await findRunning(dataFolder()))) return known;
  const projects = await ask<Project[]>("GET", "/projects");
  const create = async (name: string, id?: string) =>
    (await ask<Project>("POST", "/projects", { name, ...(id && { id }) })).id;
  const name = basename(folder);
  if (known) {
    const there = projects.some(({ id }) => id === known);
    return there ? known : create(name, known);
  }
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const found = projects.filter(
    (project) =>
      same(project.name, wanted ?? name) || (wanted && project.id === wanted),
  );
  if (!wanted) {
    if (found.length === 0) return create(name);
    throw new Error(
      `There is already a project called "${name}". To use it, add --project "${name}". To make a new one, rename that project first.`,
    );
  }
  if (found.length === 1 && found[0]) return found[0].id;
  throw new Error(
    found.length === 0
      ? `There is no project called "${wanted}".`
      : `Several projects are called "${wanted}". Use an ID: ${found.map(({ id }) => id).join(", ")}`,
  );
}

type Change = { file: string; before: string | null; after: string | null };

// agent.TOOLS.2
/** Verify the destination before creating a project or writing any files.
 * In particular, never follow a repository link into personal settings. */
export async function readSetting(
  root: string,
  file: string,
  mode: "init" | "doctor",
) {
  const path = join(root, file);
  let current = root;
  for (const name of file.split("/")) {
    const parent = current;
    current = join(parent, name);
    const entry = await lstat(current).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!entry) {
      if (mode === "init") await access(parent, constants.W_OK);
      return null;
    }
    if (
      current === path
        ? !entry.isFile() || entry.nlink > 1
        : !entry.isDirectory()
    ) {
      throw new Error(`Check ${file} for links or an unexpected file type.`);
    }
  }
  return readIfThere(path);
}

// agent.SKILL.4
/** Upgrade only the bundled version that had Claude-specific permissions. */
export function sharedSkill(before: string | null, bundled: string) {
  if (before === null) return bundled;
  const hash = createHash("sha256")
    .update(before.replaceAll("\r\n", "\n"))
    .digest("hex");
  return hash ===
    "07542fd16cc3585ba2e7255658d2514fd7e51466f0d718ec0c940d103d4c26e8"
    ? bundled
    : before;
}

// agent.INIT.1, agent.CODEX.3
/** Prepare all selected tools before registering the repository. */
export async function init(
  place: string,
  wanted?: string,
  tools = "claude",
): Promise<string[]> {
  const selected = selectTools(tools);
  const top = await git(resolve(place), "rev-parse", "--show-toplevel");
  if (!top) throw new Error(`${resolve(place)} is not in a Git repository.`);
  const root = resolve(top);
  const bundled = await bundledSkill();
  const settings = toolFiles.claude.hook;
  const changes: Change[] = [];
  const notes: string[] = [];

  async function prepare(
    file: string,
    edit: (text: string | null) => string | null,
    manual: string,
  ) {
    try {
      const before = await readSetting(root, file, "init");
      const after = edit(before);
      if (before !== null && after !== before)
        await access(join(root, file), constants.W_OK);
      changes.push({ file, before, after });
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      throw new Error(
        `${file} — ${why}\nNothing was changed. Check this file and merge the following by hand if needed.\n${manual}`,
      );
    }
  }

  const project = await readSetting(root, PROJECT_FILE, "init");
  const known = project === null ? null : projectIn(project);
  if (selected.has("claude")) {
    const file = toolFiles.claude.connection;
    await prepare(
      file,
      (text) => {
        const next = editJson(text, file, withServer(file));
        const used = JSON.parse(next ?? "{}").mcpServers[PRODUCT_NAME];
        if (!isDeepStrictEqual(used, connection)) {
          notes.push(
            "",
            `"${PRODUCT_NAME}" in .mcp.json was changed by someone, so it was kept. If the tools of ${PRODUCT_NAME} do not work, replace it with:`,
            `"${PRODUCT_NAME}": ${JSON.stringify(connection)}`,
          );
        }
        return next;
      },
      JSON.stringify({ mcpServers: { [PRODUCT_NAME]: connection } }, null, 2),
    );
  }
  if (selected.has("codex")) {
    await prepare(
      toolFiles.codex.connection,
      (text) => withCodexServer(text ?? ""),
      codexConnection,
    );
  }
  for (const tool of selected) {
    const codex = tool === "codex";
    const { hook: file, skill } = toolFiles[tool];
    const group = codex ? codexHook : claudeHook;
    await prepare(
      file,
      (text) => editJson(text, file, (json) => withHook(json, file, codex)),
      JSON.stringify({ hooks: { PreToolUse: [group] } }, null, 2),
    );
    await prepare(
      skill,
      (text) => {
        const next = sharedSkill(text, bundled);
        if (
          next.replaceAll("\r\n", "\n") !== bundled.replaceAll("\r\n", "\n")
        ) {
          notes.push(
            "",
            `Your ${skill} differs from the one that comes with ${PRODUCT_NAME}. To get the new one, move yours aside and run this again.`,
          );
        }
        return next;
      },
      bundled,
    );
  }

  const running = await findRunning(dataFolder());
  const id = await findProject(known, root, wanted);
  if (running) await ask("PUT", `/projects/${id}/folder`, { folder: root });
  changes.unshift({
    file: PROJECT_FILE,
    before: project,
    after: project ?? `${JSON.stringify({ project: id }, null, 2)}\n`,
  });
  const said: string[] = [];
  for (const { file, before, after } of changes) {
    if (after === null || after === before) {
      said.push(`Kept     ${file}`);
      continue;
    }
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), after);
    said.push(`${before === null ? "Added  " : "Changed"}  ${file}`);
  }

  if (
    selected.has("claude") &&
    (await git(root, "check-ignore", settings)) === null
  ) {
    notes.push(
      "",
      `Add ${settings} to .gitignore. It holds paths that are only right on this computer.`,
    );
  }
  if (!running) {
    notes.push(
      "",
      `Run this again while ${PRODUCT_NAME} is running, so approved plans can be saved here.`,
    );
  }
  if (selected.has("codex")) {
    notes.push(
      "",
      `Make sure "${PRODUCT_NAME} --help" works on PATH. Open this repository in Codex and trust the project.`,
      "Then open /hooks, review the apply_patch hook and trust it. The hook does nothing until you trust both.",
      `Check /mcp for ${PRODUCT_NAME} and use $visual-plan to draft a plan.`,
    );
  }
  return [...said, ...notes];
}
