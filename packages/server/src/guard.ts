import { PRODUCT_NAME } from "@planner/schema";
import type { MiddlewareHandler } from "hono";
import { forbidden } from "./problem.ts";
import { sameSecret } from "./secrets.ts";

// auth.LOCAL.1, agent.LOCAL.3
/**
 * Refuses requests that other websites make. A foreign Host means a website
 * pointed its own name at this computer. A foreign Origin means one of its
 * pages sent the request. Not every request has an Origin, so what the browser
 * says about where it comes from is checked too.
 */
export function onlyLocal(hosts: () => readonly string[]): MiddlewareHandler {
  return async (c, next) => {
    const allowed = hosts();
    const host = c.req.header("host");
    if (!host || !allowed.includes(host)) {
      throw forbidden("This address is not allowed.");
    }
    const origin = c.req.header("origin");
    const foreign =
      origin !== undefined &&
      !allowed.some((name) => origin === `http://${name}`);
    const site = c.req.header("sec-fetch-site") ?? "none";
    const outside = !["same-origin", "none"].includes(site);
    // Following a link from another website to this page is fine.
    const isLink = c.req.header("sec-fetch-mode") === "navigate";
    if (foreign || (outside && !isLink)) {
      throw forbidden("Other websites cannot use this server.");
    }
    await next();
    // Nobody signs in, so a website that shows this page inside its own could
    // trick a person into pressing Approve.
    c.header("Content-Security-Policy", "frame-ancestors 'none'");
  };
}

// agent.CONNECT.2
/** Lets in programs that can read this user's files, and nothing else. */
export function onlyPrograms(secret: string): MiddlewareHandler {
  return async (c, next) => {
    if (!sameSecret(c.req.header("x-planner-secret") ?? "", secret)) {
      throw forbidden(
        `Only the programs of ${PRODUCT_NAME} can do this. If your coding tool cannot connect, run "${PRODUCT_NAME} init" in the repository again.`,
      );
    }
    await next();
  };
}

// agent.LOCAL.3
/**
 * A browser always says which page a change comes from, and the check above
 * only lets the planner page through. A request that says nothing is from
 * another program, which has no business acting as the person.
 */
export const changesFromPage: MiddlewareHandler = async (c, next) => {
  const reads = ["GET", "HEAD"].includes(c.req.method);
  if (!reads && c.req.header("origin") === undefined) {
    throw forbidden(`Only a person can do this, on the ${PRODUCT_NAME} page.`);
  }
  await next();
};
