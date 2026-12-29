import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import {
  asProposal,
  PRODUCT_NAME,
  planText,
  requestedChanges,
  termSchema,
} from "@planner/schema";
import type { Actor } from "./audit.ts";
import { listThreads, replyToThread } from "./comments.ts";
import type { Database } from "./database.ts";
import { listTerms, suggestTerm } from "./glossary.ts";
import { agentTools } from "./mcpTools.ts";
import { getPlan, proposeRevision, readPlan } from "./plans.ts";
import { Problem } from "./problem.ts";
import { tracePlan } from "./repository.ts";
import { searchPlans } from "./search.ts";
import { declarePatch, startPlan } from "./work.ts";

type Options = {
  db: Database;
  /** The address of a plan in the browser. */
  linkTo: (planId: string) => string;
};

/** Runs a tool. A problem becomes an answer that says what to do about it. */
async function answer(work: () => Promise<unknown>) {
  try {
    const result = await work();
    const text =
      typeof result === "string" ? result : JSON.stringify(result, null, 1);
    return { content: [{ type: "text" as const, text }] };
  } catch (error) {
    let text = "Something went wrong on the server. Nothing was changed.";
    if (error instanceof Problem) {
      const { message, errors = [] } = error.body;
      text = [
        message,
        ...errors.map(({ path, message }) => `- ${path}: ${message}`),
      ].join("\n");
    } else {
      console.error(error);
    }
    return { content: [{ type: "text" as const, text }], isError: true };
  }
}

// mcp.TOOLS.1
/** The tools an agent has. None of them approves or removes anything. */
function serverFor(actor: Actor, { db, linkTo }: Options) {
  const server = new McpServer({ name: PRODUCT_NAME, version: "1.0.0" });

  server.registerTool(
    "search_plans",
    agentTools.search_plans,
    ({ projectId, query }) =>
      answer(async () => ({
        plans: (await searchPlans(db, projectId, query)).map((plan) => ({
          ...plan,
          link: linkTo(plan.planId),
        })),
      })),
  );

  server.registerTool("start_plan", agentTools.start_plan, (input) =>
    answer(async () => {
      const { planId, created } = await startPlan(db, actor, input);
      const { revision, approved } = await readPlan(db, planId);
      return {
        planId,
        link: linkTo(planId),
        revision,
        approved,
        next: created
          ? "Send the plan with propose_revision and basedOn 0."
          : "This feature already had a plan. Read it with get_plan before you change it.",
      };
    }),
  );

  server.registerTool(
    "propose_revision",
    agentTools.propose_revision,
    ({ planId, basedOn, ...proposal }) =>
      answer(async () => ({
        ...(await proposeRevision(db, actor, planId, basedOn, proposal)),
        approved: false,
        link: linkTo(planId),
        next: "Share the link and stop. Do not edit code until a person approves this revision.",
      })),
  );

  server.registerTool("get_plan", agentTools.get_plan, ({ planId }) =>
    answer(async () => {
      const { plan, approved, revisionId, ...about } = await readPlan(
        db,
        planId,
      );
      const open = (await listThreads(db, planId)).filter(
        (thread) => !thread.resolved,
      );
      // What the code says only counts for the plan that is approved.
      const trace = approved ? await tracePlan(db, planId) : null;
      const state = approved ? "planned" : "not approved";
      const proposal = asProposal(plan);
      return {
        ...about,
        approved,
        // approve.REQUEST.1
        changesRequested:
          requestedChanges(open, revisionId ?? "")?.comments[0]?.text ?? null,
        openComments: open.length,
        link: linkTo(planId),
        plan: proposal,
        stepStates: Object.fromEntries(
          plan.steps.map((step) => [
            step.id,
            step.retired ? "retired" : (trace?.steps[step.id]?.state ?? state),
          ]),
        ),
      };
    }),
  );

  // agent.CHAT.5
  server.registerTool(
    "read_plan_text",
    agentTools.read_plan_text,
    ({ planId }) =>
      answer(async () => {
        const { plan, revision, approved } = await readPlan(db, planId);
        const state = approved ? "approved" : "not approved";
        const which = revision ? `Revision ${revision}` : "Not submitted yet";
        return `${which}, ${state}.\n\n${planText(plan)}`;
      }),
  );

  server.registerTool(
    "list_comments",
    agentTools.list_comments,
    ({ planId, includeResolved }) =>
      answer(async () => {
        const { plan } = await readPlan(db, planId);
        const { revisions } = await getPlan(db, planId);
        const names = {
          node: new Map(plan.nodes.map(({ id, title }) => [id, title])),
          link: new Map(plan.links.map(({ id, label }) => [id, label])),
          step: new Map(plan.steps.map(({ id, text }) => [id, text])),
          revision: new Map(
            revisions.map(({ id, number }) => [id, `Revision ${number}`]),
          ),
        };
        const threads = await listThreads(db, planId);
        return {
          threads: threads
            .filter((thread) => includeResolved || !thread.resolved)
            .map(({ id, target, resolved, comments }) => ({
              threadId: id,
              about: {
                ...target,
                text: names[target.kind].get(target.id) ?? null,
              },
              resolved,
              comments: comments.map(({ author, text, createdAt }) => ({
                author,
                text,
                createdAt,
              })),
            })),
        };
      }),
  );

  server.registerTool(
    "reply_comment",
    agentTools.reply_comment,
    ({ threadId, text }) =>
      answer(async () => {
        await replyToThread(db, actor, threadId, text);
        return { sent: true };
      }),
  );

  server.registerTool("declare_patch", agentTools.declare_patch, (input) =>
    answer(async () => {
      await declarePatch(db, actor, input);
      return { allowed: true, until: "the next commit on this branch" };
    }),
  );

  // glossary.AGENT.1
  server.registerTool(
    "get_glossary",
    agentTools.get_glossary,
    ({ projectId }) =>
      answer(async () => ({
        terms: (await listTerms(db, projectId)).map(
          ({ term, meaning, otherNames }) => ({ term, meaning, otherNames }),
        ),
      })),
  );

  server.registerTool(
    "suggest_term",
    agentTools.suggest_term,
    ({ projectId, ...input }) =>
      answer(async () => {
        const entry = termSchema.safeParse(input);
        if (!entry.success) {
          throw new Problem(400, {
            code: "invalid",
            message: "The term was not suggested.",
            errors: entry.error.issues.map(({ path, message }) => ({
              path: path.join("."),
              message,
            })),
          });
        }
        await suggestTerm(db, actor, projectId, entry.data);
        return { suggested: true, next: "A person decides whether to add it." };
      }),
  );

  return server;
}

/** Answers MCP requests, each in the name of the agent that sent it. */
export function mcpHandler(options: Options) {
  const handler = createMcpHandler(({ authInfo }) => {
    if (!authInfo) throw new Error("An MCP request came without an agent.");
    return serverFor({ kind: "agent", id: authInfo.clientId }, options);
  });
  return (request: Request, agent: Actor) =>
    handler.fetch(request, {
      authInfo: { token: "", clientId: agent.id, scopes: [] },
    });
}
