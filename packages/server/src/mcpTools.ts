import { FEATURE_PATTERN, proposalShape } from "@planner/schema";
import { z } from "zod";

const words = z.string().trim().min(1, "This cannot be empty.");
const projectId = z
  .uuid('Use the "project" value from planner.json in the repository.')
  .describe('The "project" value from planner.json in the repository.');
const planId = z.uuid("Use the planId that start_plan or search_plans gave.");
const branch = words.describe(
  'The Git branch you work on, from "git branch --show-current".',
);

const reads = { readOnlyHint: true };
const adds = { readOnlyHint: false, destructiveHint: false };

// agent.CHAT.1
/** Only in "planner mcp", which shows the form. The server has no such tool. */
export const chatTool = {
  description:
    "Show the person a form to approve the newest revision of a plan, or to ask for changes. Call this only when they ask to approve in the chat. You cannot answer the form, and a chat message is not an answer to it. If this fails or times out, nothing was approved.",
  inputSchema: z.strictObject({ planId }),
  annotations: adds,
};

// mcp.TOOLS.1
/**
 * What an agent is told about each tool. This file does not load the server,
 * so the command that connects an agent starts quickly.
 */
export const agentTools = {
  search_plans: {
    description:
      "Find earlier plans and decisions to reuse. Call this before you draft a plan.",
    inputSchema: z.strictObject({
      projectId: projectId.optional(),
      query: z
        .string()
        .describe("Words to look for. Leave it empty to list every plan."),
    }),
    annotations: reads,
  },
  start_plan: {
    description:
      "Start work on a feature in the current branch, and get the link to its plan. If the feature already has a plan, that plan is used again. Then send the plan with propose_revision.",
    inputSchema: z.strictObject({
      projectId,
      branch,
      feature: z
        .string()
        .regex(
          FEATURE_PATTERN,
          'Start with a lowercase letter, then use lowercase letters, numbers and hyphens, such as "notifications".',
        )
        .describe(
          "A short name that never changes. Every step ID starts with it.",
        ),
      title: words,
    }),
    annotations: adds,
  },
  propose_revision: {
    description:
      "Send a full plan for a person to review. Send every part each time, not only what changed. After this, share the link and stop until the person answers.",
    inputSchema: z.strictObject({
      planId,
      basedOn: z
        .int()
        .min(0)
        .describe(
          "The number of the revision you read before writing this, or 0 when there is none.",
        ),
      ...proposalShape,
    }),
    annotations: adds,
  },
  get_plan: {
    description:
      "Read the newest revision of a plan, whether it is approved or a person asked for changes, and the state of its steps.",
    inputSchema: z.strictObject({ planId }),
    annotations: reads,
  },
  // agent.CHAT.5
  read_plan_text: {
    description:
      "Get the newest revision of a plan as text for a person, with its parts, steps and decisions. Use it when they want to review the plan in the chat, and show them the text unchanged.",
    inputSchema: z.strictObject({ planId }),
    annotations: reads,
  },
  list_comments: {
    description:
      "Read the comments on a plan. Answer each open one with reply_comment, and change the plan where needed.",
    inputSchema: z.strictObject({
      planId,
      includeResolved: z.boolean().default(false),
    }),
    annotations: reads,
  },
  reply_comment: {
    description:
      "Answer a comment. Say what you changed, or why you did not. Only a person can resolve it.",
    inputSchema: z.strictObject({
      threadId: z.uuid("Use a threadId from list_comments."),
      text: words,
    }),
    annotations: adds,
  },
  declare_patch: {
    description:
      "Record that a change is too small for a plan. It allows edits in this branch until the next commit. Never use it for a new API, table, queue or permission.",
    inputSchema: z.strictObject({
      projectId,
      branch,
      commit: z
        .string()
        .regex(
          /^([0-9a-f]{40}|[0-9a-f]{64}|none)$/,
          'Use the full output of "git rev-parse HEAD", or "none" when the branch has no commits.',
        )
        .describe(
          'The full output of "git rev-parse HEAD", or "none" when the branch has no commits.',
        ),
      reason: words.describe("What changes, and why it needs no plan."),
    }),
    annotations: adds,
  },
  // glossary.AGENT.1
  get_glossary: {
    description:
      "Read what the words of this project mean. Call this before you draft a plan, and use these words in it.",
    inputSchema: z.strictObject({ projectId }),
    annotations: reads,
  },
  suggest_term: {
    description:
      "Suggest a word for the glossary that may be unclear on a first read. It is added only when a person accepts it.",
    inputSchema: z.strictObject({
      projectId,
      term: words,
      meaning: words.describe("One or two plain sentences."),
      otherNames: z
        .array(words)
        .default([])
        .describe("Other words for the same thing, such as plurals."),
    }),
    annotations: adds,
  },
};
