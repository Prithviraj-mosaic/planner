import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { PRODUCT_NAME } from "@planner/schema/product";
import { readIfThere } from "./repository.ts";

export const TOKEN = `${PRODUCT_NAME.toUpperCase()}_TOKEN`;

/** Where this program is. One token there works for every repository. */
export const ownFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

/** The token in the first .env file that has one, or null. */
export async function tokenInFiles(
  folder: string,
  own = ownFolder,
): Promise<string | null> {
  for (const place of [folder, own]) {
    const text = await readIfThere(join(place, ".env"));
    const token = text && parseEnv(text.replace(/^\uFEFF/, ""))[TOKEN]?.trim();
    if (token) return token;
  }
  return null;
}

/** Whether an address stays on this computer. */
function isHere(url: string | undefined): boolean {
  const host = URL.canParse(url ?? "") && new URL(url ?? "").hostname;
  return host === "127.0.0.1" || host === "localhost";
}

// agent.TOKEN.1
/**
 * The headers Claude Code adds when it connects to the planner. A repository
 * chooses the address, so the token only goes to this computer. Without a
 * token in a file, the environment variable in .mcp.json is used.
 */
export async function mcpHeaders(
  folder: string,
  url: string | undefined,
  own?: string,
): Promise<Record<string, string>> {
  const token = isHere(url) ? await tokenInFiles(folder, own) : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}
