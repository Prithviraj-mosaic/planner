import type { Device } from "@planner/schema";
import { and, desc, eq, gt, isNotNull } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { notFound, Problem } from "./problem.ts";
import { hashSecret, newCode, newSecret } from "./secrets.ts";
import { sessions } from "./tables.ts";

/** How long a browser stays signed in after it was last used. */
export const SESSION_DAYS = 30;
/** Use is written down only this often, so reading stays quick. */
const NOTE_USE_EVERY = 5 * 60 * 1000;
export const SHORT_LINK_MINUTES = 10;

// auth.PERSON.1
/** Links that sign a browser in once. They are forgotten on restart. */
export class SignInLinks {
  /** When each link stops working, by the hash of its token. */
  #unused = new Map<string, number>();

  create(): string {
    const token = newSecret();
    this.#unused.set(hashSecret(token), Number.POSITIVE_INFINITY);
    return token;
  }

  // server.LAN.1
  /** A link that can be typed. It is easier to guess, so it expires. */
  createShort(): string {
    const token = newCode();
    const expires = Date.now() + SHORT_LINK_MINUTES * 60 * 1000;
    this.#unused.set(hashSecret(token), expires);
    return token;
  }

  /** Takes the link out of use. Returns false if it was not usable. */
  use(token: string): boolean {
    const hash = hashSecret(token);
    const expires = this.#unused.get(hash) ?? 0;
    this.#unused.delete(hash);
    return Date.now() < expires;
  }
}

const expiry = () => new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

type NewSession = {
  /** Set for a browser on another device. */
  device?: string | null;
  /** The token this browser had until now, so it is not listed twice. */
  replaces?: string | undefined;
};

export function createSession(
  db: Database,
  personId: string,
  { device = null, replaces }: NewSession = {},
) {
  const token = newSecret();
  const actor: Actor = { kind: "person", id: personId };
  return change(db, actor, async (tx) => {
    const id = crypto.randomUUID();
    if (replaces) {
      await tx
        .delete(sessions)
        .where(eq(sessions.tokenHash, hashSecret(replaces)));
    }
    await tx.insert(sessions).values({
      id,
      personId,
      tokenHash: hashSecret(token),
      expiresAt: expiry(),
      device,
    });
    return { result: token, event: { action: "session.start", subjectId: id } };
  });
}

export async function findSession(db: Database, token: string) {
  const [session] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, hashSecret(token)),
        gt(sessions.expiresAt, new Date()),
      ),
    );
  return session ?? null;
}

// auth.DEVICE.1
/**
 * Keeps a browser signed in while it is used. Returns whether this was written
 * down, because the cookie then needs a new end date too.
 */
export async function noteUse(
  db: Database,
  session: typeof sessions.$inferSelect,
  device: string | null,
): Promise<boolean> {
  const unnamed = device !== null && session.device === null;
  const age = Date.now() - session.lastUsedAt.getTime();
  if (age < NOTE_USE_EVERY && !unnamed) return false;
  await db
    .update(sessions)
    .set({
      lastUsedAt: new Date(),
      expiresAt: expiry(),
      ...(unnamed && { device }),
    })
    .where(eq(sessions.id, session.id));
  return true;
}

/** Other devices that are signed in, the last used one first. */
export async function listDevices(
  db: Database,
  current: string | undefined,
): Promise<Device[]> {
  const rows = await db
    .select()
    .from(sessions)
    .where(and(isNotNull(sessions.device), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.lastUsedAt));
  return rows.map(({ id, device, createdAt, lastUsedAt }) => ({
    id,
    name: device ?? "",
    createdAt: createdAt.toISOString(),
    lastUsedAt: lastUsedAt.toISOString(),
    current: id === current,
  }));
}

/** Signs a device out. Its next request is refused. */
export function removeDevice(db: Database, actor: Actor, id: string) {
  return change(db, actor, async (tx) => {
    const [removed] = await tx
      .delete(sessions)
      .where(and(eq(sessions.id, id), isNotNull(sessions.device)))
      .returning();
    if (!removed) throw notFound("device");
    return {
      result: { id },
      event: {
        action: "session.end",
        subjectId: id,
        detail: { name: removed.device },
      },
    };
  });
}

const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android.*Mobile/, "Android phone"],
  [/Android/, "Android tablet"],
  [/Windows/, "Windows computer"],
  [/Macintosh/, "Mac"],
  [/Linux/, "Linux computer"],
];
// In this order, because most browsers also name the ones below them.
const BROWSERS: [RegExp, string][] = [
  [/Edg/, "Edge"],
  [/SamsungBrowser/, "Samsung Internet"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Chrome|CriOS/, "Chrome"],
  [/Safari/, "Safari"],
];

/** A name such as "Android phone, Chrome", from what the browser says. */
export function deviceName(userAgent = ""): string {
  const find = (names: [RegExp, string][]) =>
    names.find(([pattern]) => pattern.test(userAgent))?.[1];
  const known = [find(SYSTEMS), find(BROWSERS)].filter(Boolean);
  return known.join(", ") || "Unknown device";
}

export const signedOut = () =>
  new Problem(401, { code: "signed-out", message: "You are not signed in." });
