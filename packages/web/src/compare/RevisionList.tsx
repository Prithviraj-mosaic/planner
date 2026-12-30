import type { Plan, RevisionSummary } from "@planner/schema";
import { approvedBy } from "../approvedBy.ts";
import { changesPath } from "../route.ts";
import { Link } from "../ui.tsx";
import { changesOf, countChanges, KINDS_OF_CHANGE } from "./changeGroups.ts";

export type Version = {
  /** How the address calls it: "draft", or the number of the revision. */
  name: string;
  label: string;
  /** Not there for the draft. */
  revision?: RevisionSummary;
  /** Not there while it loads, or when that failed. */
  plan?: Plan | undefined;
  error?: Error | null | undefined;
};

type RevisionListProps = {
  planId: string;
  /** Newest first. */
  versions: Version[];
  chosen: Version;
};

/** How much a version changed since the one before it, in words. */
function summary(version: Version, before: Version | undefined): string {
  // history.LIST.5
  if (version.error) return "Could not be loaded.";
  if (before?.error) {
    return `Its changes are not known, because ${before.label.toLowerCase()} could not be loaded.`;
  }
  if (!version.plan || (before && !before.plan)) return "Loading";
  const counts = countChanges(changesOf(before?.plan ?? null, version.plan));
  const words = KINDS_OF_CHANGE.filter((change) => counts[change] > 0).map(
    (change) => `${counts[change]} ${change}`,
  );
  return `${before ? "" : "First revision: "}${words.join(", ") || "No changes"}`;
}

const approval = (revision: RevisionSummary) => {
  const by = approvedBy(revision);
  return by ? `Approved by ${by}` : "Not approved";
};

// history.LIST.1, history.LIST.2, history.LIST.3
/** Choosing a version shows what changed since the one before it. */
export function RevisionList({ planId, versions, chosen }: RevisionListProps) {
  return (
    <nav
      aria-label="Revisions"
      className="w-52 shrink-0 overflow-y-auto border-r border-line p-2 lg:w-60 max-md:max-h-28 max-md:w-full max-md:border-r-0 max-md:border-b"
    >
      <ol className="space-y-1">
        {versions.map((version, index) => {
          const { name, label, revision } = version;
          return (
            <li key={name}>
              <Link
                to={changesPath(planId, { to: name, from: null })}
                replace
                aria-current={version === chosen ? "true" : undefined}
                className="block rounded-md border border-transparent px-3 py-2 text-xs text-muted hover:bg-hover aria-[current]:border-accent aria-[current]:bg-selected"
              >
                <span className="block text-sm font-medium text-ink">
                  {label}
                </span>
                {revision ? (
                  <span className="block">
                    <time dateTime={revision.createdAt}>
                      {new Date(revision.createdAt).toLocaleDateString([], {
                        dateStyle: "medium",
                      })}
                    </time>
                    {" · "}
                    {approval(revision)}
                  </span>
                ) : (
                  <span className="block">Not submitted yet</span>
                )}
                <span className="block text-ink">
                  {summary(version, versions[index + 1])}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
