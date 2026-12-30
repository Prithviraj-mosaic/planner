import type { Plan, RevisionSummary } from "@planner/schema";
import { useQueries } from "@tanstack/react-query";
import { ReactFlowProvider } from "@xyflow/react";
import { api, messageOf } from "../api.ts";
import { changesPath, goTo, planPath, type Versions } from "../route.ts";
import { Choice, Link } from "../ui.tsx";
import { Differences } from "./Differences.tsx";
import { RevisionList, type Version } from "./RevisionList.tsx";

const DRAFT = "draft";
/** Stands for what was there before the first revision. */
const NOTHING = "0";

type CompareProps = {
  planId: string;
  /** Newest first. */
  revisions: RevisionSummary[];
  /** The draft, when it differs from the newest revision. */
  draft: Plan | null;
  /** What the address asks for. */
  chosen: Versions;
};

// history.LIST.1, history.LIST.3
/** Every version, newest first. The content of a revision never changes. */
function useAllVersions(revisions: RevisionSummary[], draft: Plan | null) {
  const answers = useQueries({
    queries: revisions.map(({ id }) => ({
      queryKey: ["revision", id],
      queryFn: () => api.revision(id),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const versions: Version[] = revisions.map((revision, index) => ({
    name: String(revision.number),
    label: `Revision ${revision.number}`,
    revision,
    plan: answers[index]?.data?.plan,
    error: answers[index]?.error,
  }));
  if (draft) versions.unshift({ name: DRAFT, label: "Draft", plan: draft });
  return versions;
}

// approve.DIFF.1
/** The history of a plan, and two of its versions drawn as one. */
export function Compare({ planId, revisions, draft, chosen }: CompareProps) {
  const versions = useAllVersions(revisions, draft);
  // A draft that was just submitted is the newest revision now.
  const find = (name: string) =>
    versions.find((one) => one.name === name) ??
    (name === DRAFT ? versions[0] : undefined);
  const to = find(chosen.to);
  const before = to && versions[versions.indexOf(to) + 1];
  const fromName = chosen.from ?? before?.name ?? NOTHING;
  const from = find(fromName);

  // history.OPEN.2
  if (!to || (!from && fromName !== NOTHING)) {
    const missing = to ? fromName : chosen.to;
    return (
      <main className="space-y-3 p-8">
        <p role="alert">This plan has no revision "{missing}".</p>
        <Link to={planPath(planId)} className="underline">
          Open the plan
        </Link>
      </main>
    );
  }

  const choose = (next: Versions) => goTo(changesPath(planId, next), true);
  const options = versions.map(({ name, label }) => ({ value: name, label }));
  const error = to.error ?? from?.error;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* history.LIST.4 */}
      <div className="flex gap-4 border-b border-line px-4 py-2">
        <Choice
          label="From"
          value={from?.name ?? NOTHING}
          options={[...options, { value: NOTHING, label: "Nothing" }]}
          onChange={(name) => choose({ to: to.name, from: name })}
        />
        <Choice
          label="To"
          value={to.name}
          options={options}
          onChange={(name) => choose({ to: name, from: from?.name ?? NOTHING })}
        />
      </div>
      {/* history.PHONE.1: on a narrow screen the parts are below each other. */}
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <RevisionList planId={planId} versions={versions} chosen={to} />
        {error ? (
          <p role="alert" className="flex-1 p-4">
            {messageOf(error)}
          </p>
        ) : (
          to.plan &&
          (!from || from.plan) && (
            <ReactFlowProvider key={`${fromName} ${to.name}`}>
              <Differences before={from?.plan ?? null} after={to.plan} />
            </ReactFlowProvider>
          )
        )}
      </div>
    </div>
  );
}
