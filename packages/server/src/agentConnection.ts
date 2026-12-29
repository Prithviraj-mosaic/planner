import { McpServer } from "@modelcontextprotocol/server";
import {
  type ServeStdioOptions,
  serveStdio,
} from "@modelcontextprotocol/server/stdio";
import { PRODUCT_NAME } from "@planner/schema/product";
import type { ZodType } from "zod";
import { agentTools } from "./mcpTools.ts";

/** Where the planner is, and the token that proves who the agent is. */
export type Planner = { url: string; token: string };

type AgentTool = { description: string; inputSchema: ZodType };

type Answer = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

const refuse = (text: string): Answer => ({
  content: [{ type: "text", text }],
  isError: true,
});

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
  return serveStdio(
    () => {
      const server = new McpServer({ name: PRODUCT_NAME, version: "1.0.0" });
      for (const [name, about] of Object.entries<AgentTool>(agentTools)) {
        server.registerTool(name, about, async (input: unknown) => {
          let planner: Planner;
          try {
            planner = await findPlanner();
          } catch (error) {
            return refuse((error as Error).message);
          }
          try {
            return await runTool(planner, name, input);
          } catch {
            // The error is not passed on, because it can quote the token.
            return refuse(
              `${PRODUCT_NAME} did not answer. Check with get_plan or search_plans whether anything changed before you try again.`,
            );
          }
        });
      }
      return server;
    },
    { ...(transport && { transport }) },
  );
}
