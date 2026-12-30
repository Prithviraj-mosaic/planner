import type { RevisionSummary } from "@planner/schema";

// agent.CHAT.8
/** Who approved a revision and where, or nothing when nobody did. */
export const approvedBy = ({ approvals }: RevisionSummary): string =>
  approvals
    .map(({ approver, chatTool }) =>
      chatTool ? `${approver} in the chat (${chatTool})` : approver,
    )
    .join(", ");
