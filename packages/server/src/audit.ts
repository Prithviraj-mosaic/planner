import type { AuditEvent } from "@planner/schema";
import { desc, eq } from "drizzle-orm";
import type { Database } from "./database.ts";
import { agents, auditEvents, people } from "./tables.ts";

/** Who is making a change. */
export type Actor = { kind: "person" | "agent"; id: string };

type Event = {
  action: string;
  subjectId: string;
  projectId?: string;
  planId?: string;
  detail?: Record<string, unknown>;
};

// server.STORE.3
/**
 * Makes a change and records it. Both are saved together or not at all, and
 * a change cannot be made without saying what to record.
 */
export async function change<T>(
  db: Database,
  actor: Actor,
  work: (tx: Database) => Promise<{ result: T; event: Event }>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const { result, event } = await work(tx);
    await tx.insert(auditEvents).values({
      detail: {},
      ...event,
      actorKind: actor.kind,
      actorId: actor.id,
    });
    return result;
  });
}

// agent.CONNECT.4
/** What happened in a project or to one thing, newest first, and by whom. */
export async function listEvents(
  db: Database,
  about: { projectId: string } | { subjectId: string },
): Promise<AuditEvent[]> {
  const rows = await db
    .select({
      event: auditEvents,
      person: people.name,
      agent: agents.name,
    })
    .from(auditEvents)
    .leftJoin(people, eq(people.id, auditEvents.actorId))
    .leftJoin(agents, eq(agents.id, auditEvents.actorId))
    .where(
      "projectId" in about
        ? eq(auditEvents.projectId, about.projectId)
        : eq(auditEvents.subjectId, about.subjectId),
    )
    .orderBy(desc(auditEvents.position))
    .limit(500);
  return rows.map(({ event, person, agent }) => ({
    id: event.id,
    actor: {
      kind: event.actorKind,
      id: event.actorId,
      name: person ?? agent ?? "Unknown",
    },
    action: event.action,
    planId: event.planId,
    subjectId: event.subjectId,
    detail: event.detail,
    createdAt: event.createdAt.toISOString(),
  }));
}
