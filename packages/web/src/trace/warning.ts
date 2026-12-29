import { type RepositoryView, savingWarnings } from "@planner/schema";

// trace.EXPORT.1
/** What to ask before approving, or null when there is nothing to warn about. */
export function approvalWarning(
  revision: number,
  openComments: number,
  repository: RepositoryView,
): string | null {
  const reasons = savingWarnings(openComments, repository);
  if (reasons.length === 0) return null;
  return [...reasons, `Approve revision ${revision} anyway?`].join("\n\n");
}
