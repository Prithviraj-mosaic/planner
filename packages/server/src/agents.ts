import { asc, eq } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { agents } from "./tables.ts";

/** The name of a coding tool that did not say what it is called. */
const UNNAMED = "Agent";

// agent.CONNECT.3, agent.CONNECT.4
/**
 * The agent with this name, which is added the first time. The name is only a
 * label for people. Any program can give any name, so it allows nothing.
 */
export function agentCalled(db: Database, said: string): Promise<Actor> {
  const name =
    said
      .replace(/[\p{C}\s]+/gu, " ")
      .trim()
      .slice(0, 100) || UNNAMED;
  return db.transaction(async (tx) => {
    const [known] = await tx
      .select({ id: agents.id })
      .from(agents)
      .where(eq(agents.name, name))
      .orderBy(asc(agents.createdAt))
      .limit(1);
    if (known) return { kind: "agent", id: known.id };
    const agent: Actor = { kind: "agent", id: crypto.randomUUID() };
    return change(tx, agent, async (tx) => {
      await tx.insert(agents).values({ id: agent.id, name });
      return {
        result: agent,
        event: { action: "agent.add", subjectId: agent.id, detail: { name } },
      };
    });
  });
}
