import {
  type Change,
  diffPlans,
  type ItemChange,
  type Plan,
} from "@planner/schema";

export const KINDS_OF_CHANGE: Change[] = ["added", "changed", "removed"];

/** What a plan is compared with when nothing came before it. */
export const emptyPlan = (plan: Plan): Plan => ({
  ...plan,
  nodes: [],
  links: [],
  steps: [],
  decisions: [],
});

// history.LIST.2
/** What changed. Without an earlier version, everything counts as added. */
export function changesOf(before: Plan | null, after: Plan): ItemChange[] {
  if (before) return diffPlans(before, after);
  return [
    {
      kind: "plan",
      id: after.feature,
      change: "added",
      label: after.title,
      fields: [],
    },
    ...diffPlans(emptyPlan(after), after),
  ];
}

export function countChanges(changes: ItemChange[]): Record<Change, number> {
  const counts = { added: 0, changed: 0, removed: 0 };
  for (const { change } of changes) counts[change]++;
  return counts;
}

export type ChangeGroup = { id: string; title: string; changes: ItemChange[] };

// history.GROUP.1
/** The merged plan has every node and step of both versions. */
export function groupChanges(
  changes: ItemChange[],
  merged: Plan,
): ChangeGroup[] {
  const nodeOf = new Map(merged.steps.map(({ id, nodeId }) => [id, nodeId]));
  const known = new Set(merged.nodes.map(({ id }) => id));
  const kind = (wanted: ItemChange["kind"]) =>
    changes.filter((item) => item.kind === wanted);
  const steps = (belongs: (nodeId: string | null | undefined) => boolean) =>
    kind("step").filter(({ id }) => belongs(nodeOf.get(id)));
  return [
    { id: "plan", title: "The plan itself", changes: kind("plan") },
    ...merged.nodes.map((node) => ({
      id: `node:${node.id}`,
      title: node.title,
      changes: [
        ...kind("node").filter(({ id }) => id === node.id),
        ...steps((nodeId) => nodeId === node.id),
      ],
    })),
    {
      id: "loose",
      title: "Steps without a node",
      changes: steps((nodeId) => !nodeId || !known.has(nodeId)),
    },
    { id: "links", title: "Links", changes: kind("link") },
    { id: "decisions", title: "Decisions", changes: kind("decision") },
  ].filter((group) => group.changes.length > 0);
}
