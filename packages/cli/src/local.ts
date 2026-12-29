import { PRODUCT_NAME } from "@planner/schema/product";
import { dataFolder, findRunning } from "@planner/server";

/** Asks the running server, which is the only one that can use the data. */
export async function ask<T>(
  method: "GET" | "POST" | "PUT",
  path: string,
  body?: unknown,
): Promise<T> {
  const running = await findRunning(dataFolder());
  if (!running) {
    throw new Error(
      `${PRODUCT_NAME} is not running. Run "${PRODUCT_NAME} start" first.`,
    );
  }
  const response = await fetch(`${running.url}/api/local${path}`, {
    method,
    headers: {
      "x-planner-secret": running.secret,
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const answer = JSON.parse(await response.text());
  if (!response.ok) throw new Error(answer.message);
  return answer;
}
