import { lstat, realpath } from "node:fs/promises";
import { dirname } from "node:path";
import type { EditAnswer } from "@planner/schema";
import { PRODUCT_NAME } from "@planner/schema/product";
import { findPlanner } from "./connection.ts";
import { findPlace, findRepository } from "./repository.ts";

type Decision =
  { state: "allowed" } | { state: "refused" | "unknown"; reason: string };

function isAnswer(value: unknown): value is EditAnswer {
  return (
    typeof value === "object" &&
    value !== null &&
    "allowed" in value &&
    typeof value.allowed === "boolean" &&
    "reason" in value &&
    typeof value.reason === "string"
  );
}

/** A link and its target can be in different projects. For a new file,
 * resolve its nearest existing parent. A dangling link must fail the check. */
async function affectedPaths(paths: string[]) {
  const affected = new Set<string>();
  for (const path of new Set(paths)) {
    affected.add(path);
    let existing = path;
    for (;;) {
      try {
        await lstat(existing);
        break;
      } catch (error) {
        const parent = dirname(existing);
        if (
          parent === existing ||
          (error as NodeJS.ErrnoException).code !== "ENOENT"
        )
          throw error;
        existing = parent;
      }
    }
    const target = await realpath(existing);
    if (target !== existing) affected.add(target);
  }
  return affected;
}

// agent.GUARD.1, agent.GUARD.2
/** Check each affected checkout once, even when two share a project ID. */
export async function checkEdit(
  paths: string[],
  unconnected: "ignore" | "refuse" = "refuse",
): Promise<Decision> {
  try {
    if (!paths.length)
      return { state: "unknown", reason: "The edit names no file." };
    const roots = new Map<string, string>();
    for (const path of await affectedPaths(paths)) {
      const repository = await findRepository(path);
      if (repository)
        roots.set(await realpath(repository.root), repository.projectId);
      else if (unconnected === "refuse") {
        return {
          state: "unknown",
          reason: `The file "${path}" is outside any repository connected to ${PRODUCT_NAME}. Check the path or run "${PRODUCT_NAME} init" there.`,
        };
      }
    }
    if (!roots.size) return { state: "allowed" };
    const { url, secret } = await findPlanner();
    const signal = AbortSignal.timeout(10_000);
    for (const [root, projectId] of roots) {
      const { branch, commit } = await findPlace(root);
      if (!branch) {
        return {
          state: "unknown",
          reason: `Check out a Git branch in "${root}" first.`,
        };
      }
      const query = new URLSearchParams({ projectId, branch, commit });
      const response = await fetch(`${url}/api/local/may-edit?${query}`, {
        headers: { "x-planner-secret": secret },
        redirect: "error",
        signal,
      });
      const answer = response.ok ? await response.json() : null;
      if (!isAnswer(answer)) {
        return {
          state: "unknown",
          reason: `${PRODUCT_NAME} could not answer. Try again.`,
        };
      }
      if (!answer.allowed) return { state: "refused", reason: answer.reason };
    }
    return { state: "allowed" };
  } catch (error) {
    return {
      state: "unknown",
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}
