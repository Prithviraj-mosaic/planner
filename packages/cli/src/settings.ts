import { PRODUCT_NAME } from "@planner/schema/product";

export type Json = Record<string, unknown>;

/** Says whether an object from someone else's file can be added to. */
export function part(owner: Json, key: string): Json {
  const value = owner[key] ?? {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`"${key}" is not an object`);
  }
  return value as Json;
}

/** JSON without its comments and extra commas. Text in quotes stays. */
const withoutComments = (text: string) =>
  text
    .replace(
      /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
      (_, quoted) => quoted ?? "",
    )
    .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, quoted) => quoted ?? "");

function parse(text: string): Json | null {
  try {
    return part({ file: JSON.parse(text) }, "file");
  } catch {
    return null;
  }
}

/** Reads a settings file, which can have comments. Null when it cannot. */
export const readSettings = (text: string): Json | null =>
  parse(text) ?? parse(withoutComments(text));

/** Stops everything, and says what the person can add instead. */
function byHand(file: string, why: string, add: string): never {
  throw new Error(
    `${file} cannot be changed safely: ${why}. Nothing was changed. Add this to it yourself, then run this again:\n\n${add}`,
  );
}

// agent.TOOLS.2
/**
 * Changes a JSON file and leaves everything else in it as it was. Writing it
 * again would lose comments, so a file that has them is only read.
 */
export function editJson(
  text: string | null,
  file: string,
  edit: (json: Json) => Json,
  start: Json = {},
): string {
  const add = JSON.stringify(edit({}), null, 2);
  const json = text?.trim() ? readSettings(text) : start;
  if (!json) return byHand(file, "it is not valid JSON", add);
  let next: Json;
  try {
    next = edit(json);
  } catch (error) {
    return byHand(file, (error as Error).message, add);
  }
  if (text?.trim()) {
    if (JSON.stringify(next) === JSON.stringify(json)) return text;
    if (!parse(text)) return byHand(file, "it has comments", add);
  }
  const indent = text?.match(/^[ \t]+(?=")/m)?.[0] ?? "  ";
  return `${JSON.stringify(next, null, indent)}\n`;
}

/** Adds lines to the end of a file, with the line endings it already has. */
function append(text: string | null, lines: string): string {
  if (!text?.trim()) return `${lines}\n`;
  const end = text.includes("\r\n") ? "\r\n" : "\n";
  return `${text.trimEnd()}\n\n${lines}\n`.replace(/\r?\n/g, end);
}

/** The settings of Codex that start the planner connection. */
export const TOML_SECTION = [
  `[mcp_servers.${PRODUCT_NAME}]`,
  `command = "${PRODUCT_NAME}"`,
  'args = ["mcp"]',
].join("\n");

const key = (name: string) => `\\s*["']?${name}["']?\\s*`;

/** Servers that are not each in a table of their own. */
const OTHER_FORM = new RegExp(
  [
    // mcp_servers = { ... }, or mcp_servers.name = ...
    `^${key("mcp_servers")}[.=]`,
    // name.command = ..., or name = { ... }, below [mcp_servers]
    `^${key(PRODUCT_NAME)}[.=]`,
    // A table for one part of our section, such as its env.
    `^\\s*\\[${key("mcp_servers")}\\.${key(PRODUCT_NAME)}\\.`,
  ].join("|"),
  "m",
);

/** Whether a TOML file has our connection, or one that a person changed. */
export function tomlState(text: string): "none" | "ours" | "changed" {
  const section = tomlSection(text);
  if (section !== null) {
    const ours = TOML_SECTION.split("\n").slice(1).join("\n");
    return section === ours ? "ours" : "changed";
  }
  return OTHER_FORM.test(text) && text.includes(PRODUCT_NAME)
    ? "changed"
    : "none";
}

/** The lines of our section, up to the next one. Null when there is none. */
function tomlSection(text: string): string | null {
  const lines = text.split(/\r?\n/);
  const header = new RegExp(
    `^\\s*\\[${key("mcp_servers")}\\.${key(PRODUCT_NAME)}\\]`,
  );
  const from = lines.findIndex((line) => header.test(line));
  if (from < 0) return null;
  const rest = lines.slice(from + 1);
  const to = rest.findIndex((line) => /^\s*\[/.test(line));
  return rest
    .slice(0, to < 0 ? undefined : to)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .join("\n");
}

// agent.TOOLS.2
/**
 * Adds our section to the end of a TOML file, and changes nothing before it.
 * There is no TOML package here, so a file that keeps its servers in another
 * form is left to the person.
 */
export function editToml(text: string | null, file: string): string {
  if (text !== null && tomlState(text) !== "none") return text;
  if (OTHER_FORM.test(text ?? "")) {
    byHand(file, "it lists its servers in another form", TOML_SECTION);
  }
  // Our section would become part of a text that never ends.
  for (const quotes of ['"""', "'''"]) {
    if ((text ?? "").split(quotes).length % 2 === 0) {
      byHand(file, `a ${quotes} in it is not closed`, TOML_SECTION);
    }
  }
  return append(text, TOML_SECTION);
}

const START = `<!-- ${PRODUCT_NAME}:start -->`;
const END = `<!-- ${PRODUCT_NAME}:end -->`;

// agent.OTHER.1
/** Adds our marked section to a Markdown file, or replaces only that section. */
export function editSection(
  text: string | null,
  file: string,
  content: string,
): string {
  const section = `${START}\n${content}\n${END}`;
  const parts = (text ?? "").split(START);
  const ends = (text ?? "").split(END);
  if (parts.length === 1 && ends.length === 1) return append(text, section);
  const [before = "", rest = ""] = parts;
  const [, after] = rest.split(END);
  if (parts.length !== 2 || ends.length !== 2 || after === undefined) {
    return byHand(file, "the marks of our section are not in pairs", section);
  }
  const end = text?.includes("\r\n") ? "\r\n" : "\n";
  return before + section.replaceAll("\n", end) + after;
}
