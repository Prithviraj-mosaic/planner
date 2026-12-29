import {
  type ChatAnswer,
  type ChatForm,
  contentHash,
  diffPlans,
  type ItemChange,
  type Plan,
  type RepositoryView,
  requestedChanges,
  savingWarnings,
} from "@planner/schema";
import { eq } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import { listThreads, startThread } from "./comments.ts";
import type { Database } from "./database.ts";
import { approvedRevision, getPlan, getRevision, lockDraft } from "./plans.ts";
import { conflict, forbidden } from "./problem.ts";
import { getProject } from "./projects.ts";
import { approveAndSave, describeRepository } from "./repository.ts";
import type { Signer } from "./signing.ts";
import { projects } from "./tables.ts";

// agent.CHAT.2
/** Lets people approve the plans of a project in the chat, or stops it. */
export function allowChat(
  db: Database,
  actor: Actor,
  projectId: string,
  allowed: boolean,
) {
  // Checked here too, so no other way in can skip it.
  if (actor.kind !== "person") {
    throw forbidden("Only a person can change this.");
  }
  return change(db, actor, async (tx) => {
    await getProject(tx, projectId);
    await tx
      .update(projects)
      .set({ chatApproval: allowed })
      .where(eq(projects.id, projectId));
    return {
      result: { id: projectId, allowed },
      event: {
        action: "project.chat",
        subjectId: projectId,
        projectId,
        detail: { allowed },
      },
    };
  });
}

// agent.CHAT.4
/** The one revision that can be answered in the chat now, or why none can. */
async function openRevision(db: Database, planId: string) {
  const view = await getPlan(db, planId);
  const [project] = await db
    .select({ allowed: projects.chatApproval })
    .from(projects)
    .where(eq(projects.id, view.project.id));
  if (!project?.allowed) {
    throw forbidden(
      "Approving in the chat is turned off for this project. Only a person can turn it on, under the project in the list of all plans. Until then, the plan is approved on its own page.",
    );
  }
  const [newest] = view.revisions;
  if (!newest) throw conflict("This plan has no submitted revision yet.");
  if (newest.contentHash !== (await contentHash(view.draft.plan))) {
    throw conflict(
      "A person has edits in this plan that were not submitted. They have to submit or discard those first.",
    );
  }
  if (newest.approvals.length > 0) {
    throw conflict(`Revision ${newest.number} is already approved.`);
  }
  if (requestedChanges(view.threads, newest.id)) {
    throw conflict(
      `Changes to revision ${newest.number} were already requested. Send a new revision first.`,
    );
  }
  return newest;
}

/** Puts words of the plan on one line, so they cannot look like the form. */
const oneLine = (text: string) => text.replace(/[\p{C}\s]+/gu, " ").trim();

const HEADINGS = { added: "NEW", changed: "CHANGED", removed: "REMOVED" };
const OTHERS = {
  plan: ["title or summary", "title or summary"],
  node: ["part", "parts"],
  link: ["connection", "connections"],
  decision: ["decision", "decisions"],
} as const;

// agent.CHAT.3
/** What the form says. Every word about the plan comes from the plan. */
export function formText(
  number: number,
  plan: Plan,
  before: { revision: number; plan: Plan } | null,
  openComments: number,
  repository: RepositoryView,
): string {
  const nothing = { ...plan, nodes: [], links: [], steps: [], decisions: [] };
  const all = diffPlans(before?.plan ?? nothing, plan);
  const list = (change: ItemChange["change"]) => {
    const steps = all.filter(
      (item) => item.kind === "step" && item.change === change,
    );
    if (steps.length === 0) return [];
    const lines = steps.map(({ id, label }) => `- ${id}: ${oneLine(label)}`);
    return [`${HEADINGS[change]}\n${lines.join("\n")}`];
  };
  const steps = [...list("added"), ...list("changed"), ...list("removed")];
  const others = Object.entries(OTHERS).flatMap(([kind, [one, many]]) => {
    const count = all.filter((item) => item.kind === kind).length;
    return count > 0 ? [`${count} ${count === 1 ? one : many}`] : [];
  });
  return [
    `Approve revision ${number} of "${oneLine(plan.title)}" (${plan.feature})?`,
    ...savingWarnings(openComments, repository).map((text) => `NOTE: ${text}`),
    before
      ? `Steps that differ from revision ${before.revision}, which was approved last:`
      : "Nothing in this plan was approved before. Its steps:",
    ...(steps.length > 0 ? steps : ["None."]),
    ...(others.length > 0
      ? [`${before ? "Also different" : "It also has"}: ${others.join(", ")}.`]
      : []),
  ].join("\n\n");
}

/** The form for the newest revision of a plan. */
export async function chatForm(
  db: Database,
  planId: string,
): Promise<ChatForm> {
  const { id, number } = await openRevision(db, planId);
  const { plan } = await getRevision(db, id);
  const threads = await listThreads(db, planId);
  return {
    revisionId: id,
    number,
    message: formText(
      number,
      plan,
      await approvedRevision(db, planId),
      threads.filter(({ resolved }) => !resolved).length,
      await describeRepository(db, planId),
    ),
  };
}

// agent.CHAT.4, agent.CHAT.6, agent.CHAT.8
/** Carries out what a person answered, for the revision that they saw. */
export async function answerInChat(
  db: Database,
  actor: Actor,
  signer: Signer,
  revisionId: string,
  answer: ChatAnswer,
) {
  const check = async (tx: Database) => {
    const { planId, number } = await getRevision(tx, revisionId);
    // Nobody can submit or edit until this answer is saved.
    await lockDraft(tx, planId);
    const newest = await openRevision(tx, planId);
    if (newest.id !== revisionId) {
      throw conflict(
        `Revision ${number} is no longer the newest one. Show the form again for revision ${newest.number}.`,
      );
    }
    return planId;
  };
  if (answer.answer === "approve") {
    const chat = { tool: answer.tool, check };
    return approveAndSave(db, actor, signer, revisionId, chat);
  }
  return db.transaction(async (tx) => {
    const planId = await check(tx);
    const target = { kind: "revision" as const, id: revisionId };
    return startThread(tx, actor, planId, target, answer.reason);
  });
}
