import { mergePlans, type Plan } from "@planner/schema";
import { expect, test } from "vitest";
import {
  changesOf,
  countChanges,
  emptyPlan,
  groupChanges,
} from "./changeGroups.ts";

const node = (id: string, title = id) => ({
  id,
  type: "api" as const,
  title,
  description: "",
});
const step = (number: number, text: string, nodeId: string | null) => ({
  id: `f.X.${number}`,
  nodeId,
  text,
  retired: false,
});
const before: Plan = {
  schemaVersion: 1,
  project: "p",
  feature: "f",
  title: "T",
  summary: "",
  nodes: [node("a"), node("b")],
  links: [{ id: "ab", from: "a", to: "b", label: "calls" }],
  steps: [step(1, "One", "a"), step(2, "Two", "b"), step(3, "Three", null)],
  decisions: [{ id: "d", choice: "Kafka", reason: "Order", rejected: [] }],
  layout: {},
};
const after: Plan = {
  ...before,
  title: "New title",
  nodes: [node("a", "First"), node("c")],
  links: [],
  steps: [
    step(1, "One more", "a"),
    step(3, "Loose", null),
    step(4, "Four", "c"),
  ],
  decisions: [{ id: "d", choice: "Redis", reason: "Order", rejected: [] }],
};

test("history.GROUP.1: the plan comes first, then nodes with their steps, links and decisions", () => {
  const groups = groupChanges(
    changesOf(before, after),
    mergePlans(before, after),
  );
  expect(
    groups.map(({ title, changes }) => [title, changes.map(({ id }) => id)]),
  ).toEqual([
    ["The plan itself", ["f"]],
    ["First", ["a", "f.X.1"]],
    ["c", ["c", "f.X.4"]],
    ["b", ["b", "f.X.2"]],
    ["Steps without a node", ["f.X.3"]],
    ["Links", ["ab"]],
    ["Decisions", ["d"]],
  ]);
  const all = groups.flatMap(({ changes }) => changes);
  expect(all).toHaveLength(changesOf(before, after).length);
});

test("history.LIST.1: changes are counted by what happened", () => {
  expect(countChanges(changesOf(before, after))).toEqual({
    added: 2,
    changed: 5,
    removed: 3,
  });
});

test("history.LIST.2: everything in a first revision is added", () => {
  const changes = changesOf(null, before);
  expect(changes).toHaveLength(8);
  expect(new Set(changes.map(({ change }) => change))).toEqual(
    new Set(["added"]),
  );
  const groups = groupChanges(changes, mergePlans(emptyPlan(before), before));
  expect(groups[0]?.title).toBe("The plan itself");
});
