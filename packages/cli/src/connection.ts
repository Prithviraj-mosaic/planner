import { PRODUCT_NAME } from "@planner/schema/product";
import { dataFolder, findRunning } from "@planner/server";

/** Whether an address stays on this computer. */
function isHere(url: string): boolean {
  const host = URL.canParse(url) && new URL(url).hostname;
  return host === "127.0.0.1" || host === "localhost";
}

// agent.CONNECT.1
/**
 * The running planner. Its address and secret come from the data folder of
 * this user, never from the repository, so nobody has to set anything up.
 */
export async function findPlanner() {
  const running = await findRunning(dataFolder());
  if (!running || !isHere(running.url)) {
    throw new Error(
      `${PRODUCT_NAME} is not running. Ask the person to start it with "${PRODUCT_NAME} start", then try again. There is no need to connect again.`,
    );
  }
  return { url: running.url, secret: running.secret };
}
