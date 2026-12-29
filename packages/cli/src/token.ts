import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { PRODUCT_NAME } from "@planner/schema/product";
import { dataFolder, findRunning } from "@planner/server";
import { findRepository, readIfThere } from "./repository.ts";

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

// agent.TOKEN.2
/**
 * The running planner, and the token to use there. The token stays in this
 * program. The address comes from the data folder of this user, never from the
 * repository.
 */
export async function findPlanner(folder: string, own?: string) {
  const running = await findRunning(dataFolder());
  if (!running || !isHere(running.url)) {
    throw new Error(
      `${PRODUCT_NAME} is not running. Ask the person to start it with "${PRODUCT_NAME} start", then try again. There is no need to connect again.`,
    );
  }
  const root = (await findRepository(folder))?.root ?? folder;
  const token = (await tokenInFiles(root, own)) ?? process.env[TOKEN];
  if (!token) {
    throw new Error(
      `There is no ${TOKEN}. Ask the person to make a token with "${PRODUCT_NAME} token create" and to put it in a .env file, then try again. There is no need to connect again.`,
    );
  }
  return { url: running.url, token, secret: running.secret };
}

// agent.TOKEN.1
/**
 * The headers for a connection that "planner init" made before it used
 * "planner mcp". A repository chooses the address, so the token only goes to
 * this computer. Without a token in a file, the environment variable in
 * .mcp.json is used.
 */
export async function mcpHeaders(
  folder: string,
  url: string | undefined,
  own?: string,
): Promise<Record<string, string>> {
  const token = isHere(url) ? await tokenInFiles(folder, own) : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}
