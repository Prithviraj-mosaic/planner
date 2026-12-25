import { PRODUCT_NAME } from "@planner/schema";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { findAgent } from "./agentTokens.ts";
import type { Actor } from "./audit.ts";
import type { Database } from "./database.ts";
import { forbidden, Problem } from "./problem.ts";
import {
  deviceName,
  findSession,
  noteUse,
  SESSION_DAYS,
  signedOut,
} from "./signIn.ts";

export type Env = {
  Variables: { actor: Actor; sessionId?: string };
  /** Set by the server that listens on the network, never by a caller. */
  Bindings: { fromNetwork?: boolean };
};

export const SESSION_COOKIE = `${PRODUCT_NAME}_session`;

// auth.LOCAL.1
/**
 * Refuses requests that other websites make. A foreign Host means a website
 * pointed its own name at this computer. A foreign Origin means one of its
 * pages sent the request.
 */
export function onlyLocal(hosts: () => readonly string[]): MiddlewareHandler {
  return async (c, next) => {
    const allowed = hosts();
    const host = c.req.header("host");
    if (!host || !allowed.includes(host)) {
      throw forbidden("This address is not allowed.");
    }
    const origin = c.req.header("origin");
    if (
      origin !== undefined &&
      !allowed.some((name) => origin === `http://${name}`)
    ) {
      throw forbidden("Other websites cannot use this server.");
    }
    await next();
  };
}

// server.LAN.1
/** Keeps what only this computer needs away from the network. */
export const notFromNetwork: MiddlewareHandler<Env> = async (c, next) => {
  if (c.env?.fromNetwork) {
    throw forbidden(
      `This only works on the computer that runs ${PRODUCT_NAME}.`,
    );
  }
  await next();
};

export function setSessionCookie(c: Context, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    // Safari refuses Secure cookies over HTTP, even from this computer.
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Strict",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

/** The name of the device that is calling, or null for this computer. */
export const deviceOf = (c: Context<Env>) =>
  c.env?.fromNetwork ? deviceName(c.req.header("user-agent")) : null;

const bearerOf = (c: Context) =>
  c.req.header("authorization")?.match(/^Bearer (.+)$/i)?.[1];

/** The agent whose token came with a request. A cookie does not count. */
export async function agentOf(db: Database, c: Context): Promise<Actor> {
  const token = bearerOf(c);
  const agent = token ? await findAgent(db, token) : null;
  if (agent) return agent;
  throw new Problem(401, {
    code: "signed-out",
    message: `This needs an agent token. Make one with "${PRODUCT_NAME} token create" and keep it in ${PRODUCT_NAME.toUpperCase()}_TOKEN.`,
  });
}

/** Finds out who is calling. A caller that is nobody gets no further. */
export function authenticate(db: Database): MiddlewareHandler<Env> {
  return async (c, next) => {
    const bearer = bearerOf(c);
    const cookie = getCookie(c, SESSION_COOKIE);
    let actor: Actor | null = null;
    // A request with a token is from an agent, even if it also has a cookie.
    if (bearer) actor = await findAgent(db, bearer);
    else if (cookie) {
      const session = await findSession(db, cookie);
      if (session) {
        actor = { kind: "person", id: session.personId };
        c.set("sessionId", session.id);
        if (await noteUse(db, session, deviceOf(c))) {
          setSessionCookie(c, cookie);
        }
      }
    }
    if (!actor) throw signedOut();
    c.set("actor", actor);
    await next();
  };
}

// auth.AGENT.2
/** Agents can read here. They make changes only through their own tools. */
export const agentsOnlyRead: MiddlewareHandler<Env> = async (c, next) => {
  if (c.get("actor").kind === "agent" && c.req.method !== "GET") {
    throw forbidden("Only a person can do this.");
  }
  await next();
};
