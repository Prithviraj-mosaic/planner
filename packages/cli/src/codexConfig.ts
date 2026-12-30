import { PRODUCT_NAME } from "@planner/schema/product";

const section = `mcp_servers.${PRODUCT_NAME}`;
export const codexConnection = `[${section}]
command = "${PRODUCT_NAME}"
args = ["mcp"]
`;

function unsafe(): never {
  throw new Error("Could not safely add the planner connection.");
}

/** For inspection only. Keep # inside strings and convert simple literal
 * strings so we can read ordinary Codex settings with JSON.parse. */
function settingLine(line: string) {
  return line
    .replace(/"(?:[^"\\]|\\.)*"|'[^']*'|#.*/g, (part) => {
      if (part.startsWith("#")) return "";
      if (part.startsWith("'")) return JSON.stringify(part.slice(1, -1));
      return part;
    })
    .trim();
}

function scalar(value: unknown) {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
  );
}

// agent.TOOLS.2
/** Only append a table. Accept simple tables, scalars and lists. Leave
 * unfamiliar TOML untouched rather than guessing where a section ends. */
export function withCodexServer(text: string): string {
  const lines = text.split(/\r?\n/).map(settingLine).values();
  const tables = new Set<string>();
  const settings = new Map<string, unknown>();
  let table = "";
  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith("[")) {
      if (!line.endsWith("]")) unsafe();
      table = line
        .slice(1, -1)
        .trim()
        .replace(/\s*\.\s*/g, ".");
      if (
        !/^[\w-]+(?:\.[\w-]+)*$/.test(table) ||
        tables.has(table) ||
        settings.has(table)
      )
        unsafe();
      tables.add(table);
      continue;
    }
    const entry = /^([\w-]+)\s*=\s*(.+)$/.exec(line);
    if (!entry?.[1] || !entry[2]) unsafe();
    const key = table ? `${table}.${entry[1]}` : entry[1];
    if (
      settings.has(key) ||
      tables.has(key) ||
      key === "mcp_servers" ||
      key === section
    )
      unsafe();
    let raw = entry[2];
    if (raw.startsWith("[")) {
      while (!raw.endsWith("]")) {
        const next = lines.next();
        if (next.done) unsafe();
        raw += `\n${next.value}`;
      }
      raw = raw.replace(/,\s*\]$/, "]");
    }
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      unsafe();
    }
    if (!(Array.isArray(value) ? value.every(scalar) : scalar(value))) unsafe();
    settings.set(key, value);
  }
  if (tables.has(section)) {
    const args = settings.get(`${section}.args`);
    if (
      settings.get(`${section}.command`) !== PRODUCT_NAME ||
      !Array.isArray(args) ||
      args.length !== 1 ||
      args[0] !== "mcp" ||
      settings.has(`${section}.url`) ||
      settings.get(`${section}.enabled`) === false
    )
      unsafe();
    return text;
  }
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const gap = text && !text.endsWith("\n") ? newline : "";
  return text + gap + codexConnection.replaceAll("\n", newline);
}
