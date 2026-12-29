import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  type ClientCapabilities,
  type Implementation,
  inputRequired,
  inputResponse,
  McpServer,
  type ServerContext,
} from "@modelcontextprotocol/server";
import {
  type ServeStdioOptions,
  serveStdio,
} from "@modelcontextprotocol/server/stdio";
import type {
  ApiProblem,
  ApprovalAnswer,
  ChatAnswer,
  ChatForm,
} from "@planner/schema";
import { PRODUCT_NAME } from "@planner/schema/product";
import type { ZodType } from "zod";
import { agentTools, chatTool } from "./mcpTools.ts";

/** Where the planner is, and what this program proves itself with. */
export type Planner = {
  url: string;
  /** Says which agent this is. It cannot approve anything. */
  token: string;
  /** Shows that this is a program of the person who runs the planner. */
  secret: string;
};

type AgentTool = { description: string; inputSchema: ZodType };

type Answer = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

const say = (text: string): Answer => ({ content: [{ type: "text", text }] });
const refuse = (text: string): Answer => ({ ...say(text), isError: true });

/** Runs one tool on the planner. It answers with one message in a stream. */
async function runTool(
  { url, token }: Planner,
  name: string,
  input: unknown,
): Promise<Answer> {
  const response = await fetch(`${url}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: input },
    }),
    // The token goes to this address and nowhere else.
    redirect: "error",
  });
  const text = await response.text();
  if (response.status === 401) {
    const variable = `${PRODUCT_NAME.toUpperCase()}_TOKEN`;
    return refuse(
      `${PRODUCT_NAME} does not accept the token in ${variable}. Ask the person to make a new one with "${PRODUCT_NAME} token create" and to put it in the .env file. Then try again. There is no need to connect again.`,
    );
  }
  const { result, error } = JSON.parse(
    text.match(/^data: (.+)$/m)?.[1] ?? text,
  );
  if (result) return result;
  return refuse(error?.message ?? `${PRODUCT_NAME} could not answer.`);
}

/** Thrown when the planner said no, in words that the agent may see. */
class Refused extends Error {}

/** Asks what the token of an agent cannot, in the name of the person. */
async function asPerson<T>(
  { url, secret }: Planner,
  path: string,
  body?: ChatAnswer,
): Promise<T> {
  const response = await fetch(`${url}/api/local/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "x-planner-secret": secret,
      ...(body && { "content-type": "application/json" }),
    },
    ...(body && { body: JSON.stringify(body) }),
    redirect: "error",
  });
  const answer = await response.json();
  if (!response.ok) throw new Refused((answer as ApiProblem).message);
  return answer as T;
}

const NOTHING = "Nothing was approved.";
const APPROVE = "Approve";
const CHANGES = "Request changes";

/** Which coding tool this is, and whether it can show a form. */
function toolOf(server: McpServer, { mcpReq }: ServerContext) {
  // Newer tools say it with every request, and older ones when they connect.
  // The library checks these two, but leaves them out of its type.
  const sent = mcpReq.envelope as
    | {
        [CLIENT_INFO_META_KEY]?: Implementation;
        [CLIENT_CAPABILITIES_META_KEY]?: ClientCapabilities;
      }
    | undefined;
  const info = sent?.[CLIENT_INFO_META_KEY] ?? server.server.getClientVersion();
  const { elicitation } =
    sent?.[CLIENT_CAPABILITIES_META_KEY] ??
    server.server.getClientCapabilities() ??
    {};
  return {
    name: (info?.title || info?.name || "unknown tool").slice(0, 100),
    // A tool that names no kind of form means this one.
    showsForms: Boolean(elicitation && (elicitation.form || !elicitation.url)),
  };
}

type Shown = ChatForm & { planId: string };

// agent.CHAT.1
/** Shows the form. No answer is chosen in it beforehand. */
function showForm(id: string, message: string) {
  return inputRequired({
    requestState: id,
    inputRequests: {
      form: inputRequired.elicit({
        message,
        requestedSchema: {
          type: "object",
          properties: {
            answer: {
              type: "string",
              title: "Your answer",
              enum: [APPROVE, CHANGES],
            },
            changes: {
              type: "string",
              title: "What should change?",
              description: `Only for "${CHANGES}", which needs it.`,
            },
          },
          required: ["answer"],
        },
      }),
    },
  });
}

// agent.CHAT.6, agent.CHAT.7
/** What the person chose, or why it does not count. */
function readForm(
  reply: ReturnType<typeof inputResponse>,
  tool: string,
): ChatAnswer | string {
  if (reply.kind !== "elicit") return `The form got no answer. ${NOTHING}`;
  if (reply.action === "cancel") {
    return `The form was closed without an answer, or there is no person in this session. ${NOTHING}`;
  }
  if (reply.action === "decline") {
    return `The person declined to answer the form. ${NOTHING}`;
  }
  const { answer, changes } = reply.content ?? {};
  const reason = typeof changes === "string" ? changes.trim() : "";
  if (answer === APPROVE) {
    if (!reason) return { answer: "approve", tool };
    return `The person chose "${APPROVE}", but also wrote what should change: ${reason}\n\n${NOTHING} Ask them which of the two they meant, then show the form again.`;
  }
  if (answer !== CHANGES) return `The form got no answer. ${NOTHING}`;
  if (reason) return { answer: "changes", tool, reason };
  return `The person chose "${CHANGES}" without saying what should change, so nothing was recorded. Ask them, then show the form again.`;
}

/** Passes the person's answer on, and tells the agent what came of it. */
async function sendAnswer(
  planner: Planner,
  { revisionId, number }: ChatForm,
  answer: ChatAnswer,
): Promise<Answer> {
  const path = `revisions/${revisionId}/answer`;
  if (answer.answer === "changes") {
    await asPerson(planner, path, answer);
    return say(
      `The person asked for changes to revision ${number}: ${answer.reason}\n\nSend a new revision with propose_revision. Do not edit code until it is approved.`,
    );
  }
  const saved = await asPerson<ApprovalAnswer>(planner, path, answer);
  return say(
    [
      `The person approved revision ${number}. You can start to build it.`,
      ...(saved.files.length > 0
        ? [`Saved in the repository: ${saved.files.join(", ")}.`]
        : []),
      ...(saved.problem
        ? [`It was not saved in the repository: ${saved.problem}`]
        : []),
    ].join("\n"),
  );
}

// agent.TOKEN.2, agent.TOKEN.3, agent.CODEX.4, agent.OPENCODE.3
/**
 * Connects a coding tool to the planner over standard input and output. The
 * planner is looked up again for every call, so it can stop and start, or get
 * a new token, while the coding tool stays connected.
 */
export function serveAgent(
  /** Throws an error that says what to do when there is nothing to use. */
  findPlanner: () => Promise<Planner>,
  transport?: ServeStdioOptions["transport"],
) {
  /** Forms that wait for an answer. Each one is answered once at most. */
  const waiting = new Map<string, Shown>();

  /** Runs some work on the planner, and explains what goes wrong. */
  async function withPlanner<T>(work: (planner: Planner) => Promise<T>) {
    let planner: Planner;
    try {
      planner = await findPlanner();
    } catch (error) {
      return refuse((error as Error).message);
    }
    try {
      return await work(planner);
    } catch (error) {
      if (error instanceof Refused) return refuse(error.message);
      // The error is not passed on, because it can quote the token.
      return refuse(
        `${PRODUCT_NAME} did not answer. Check with get_plan or search_plans whether anything changed before you try again.`,
      );
    }
  }

  return serveStdio(
    () => {
      const server = new McpServer(
        { name: PRODUCT_NAME, version: "1.0.0" },
        // Someone who is on the way may need a while to read a plan.
        { inputRequired: { roundTimeoutMs: 60 * 60_000 } },
      );
      for (const [name, about] of Object.entries<AgentTool>(agentTools)) {
        server.registerTool(name, about, (input: unknown) =>
          withPlanner((planner) => runTool(planner, name, input)),
        );
      }

      // agent.CHAT.1, agent.CHAT.7
      server.registerTool("approve_in_chat", chatTool, ({ planId }, ctx) => {
        const tool = toolOf(server, ctx);
        const id = ctx.mcpReq.requestState<string>();
        if (id === undefined) {
          if (!tool.showsForms) {
            return refuse(
              `This coding tool cannot show a form. ${NOTHING} The person can approve the plan on its page.`,
            );
          }
          return withPlanner(async (planner) => {
            const path = `plans/${planId}/form`;
            const form = await asPerson<ChatForm>(planner, path);
            const made = crypto.randomUUID();
            waiting.set(made, { ...form, planId });
            return showForm(made, form.message);
          });
        }
        const shown = waiting.get(id);
        waiting.delete(id);
        if (shown?.planId !== planId) {
          return refuse(`This form is not open any more. ${NOTHING}`);
        }
        const answer = readForm(
          inputResponse(ctx.mcpReq.inputResponses, "form"),
          tool.name,
        );
        if (typeof answer === "string") return say(answer);
        return withPlanner((planner) => sendAnswer(planner, shown, answer));
      });
      return server;
    },
    { ...(transport && { transport }) },
  );
}
