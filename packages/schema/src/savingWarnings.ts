import type { RepositoryView } from "./api.ts";

// trace.EXPORT.1
/** What a person should know before they approve. */
export function savingWarnings(
  openComments: number,
  { folder, visibility }: RepositoryView,
): string[] {
  const reasons: string[] = [];
  if (openComments > 0) {
    const count =
      openComments === 1 ? "1 comment is" : `${openComments} comments are`;
    reasons.push(`${count} still open.`);
  }
  if (folder && visibility === "public") {
    reasons.push(
      `The plan and glossary will be saved in ${folder}, and that repository is public. Anyone can read them once they are pushed.`,
    );
  }
  if (folder && visibility === "unknown") {
    reasons.push(
      `The plan and glossary will be saved in ${folder}. It could not be checked whether that repository is public, so others may be able to read them once they are pushed.`,
    );
  }
  return reasons;
}
