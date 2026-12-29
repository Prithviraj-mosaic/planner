import { expect, type Page } from "@playwright/test";
import example from "../examples/notifications.json" with { type: "json" };
import type { Plan } from "../packages/schema/src/index.ts";

export const nodes = (page: Page) => page.locator(".react-flow__node");

export const openMenu = (page: Page) =>
  page.getByRole("button", { name: "More", exact: true }).click();

/** Presses a button that is in the More menu. */
export async function fromMenu(page: Page, name: string) {
  await openMenu(page);
  await page.getByRole("button", { name, exact: true }).click();
}

/** Opens a tab of the right panel. */
export const openTab = (page: Page, name: "Details" | "Glossary") =>
  page.getByRole("tab", { name }).click();

/** Makes an empty project, so tests that run together do not share data. */
export async function newProject(page: Page, name = "Test project", at = "") {
  const response = await page.request.post(`${at}/api/projects`, {
    data: { name },
  });
  return (await response.json()).id as string;
}

/** Opens a plan and waits until every node has been measured and shown. */
export async function openPlan(page: Page, plan: Plan, at = "") {
  const response = await page.request.post(
    `${at}/api/projects/${await newProject(page, undefined, at)}/import`,
    { data: { file: { plan, comments: [] } } },
  );
  await page.goto(`${at}/plans/${(await response.json()).id}`);
  await shown(page, plan.nodes.length);
}

export async function shown(page: Page, count: number) {
  await expect(nodes(page)).toHaveCount(count);
  await expect(nodes(page).first()).toBeVisible();
}

/** Opens the example in a project of its own, also from another address. */
export const open = (page: Page, at?: string) =>
  openPlan(page, example as Plan, at);

/** Waits until the server has every change. */
export async function saved(page: Page) {
  await expect(page.getByRole("status")).toHaveText("Saved");
}

/** Lists pairs of nodes that cover each other on screen. */
export async function overlaps(page: Page): Promise<string[]> {
  return nodes(page).evaluateAll((elements) => {
    const boxes = elements.map((element) => ({
      id: element.getAttribute("data-id"),
      box: element.getBoundingClientRect(),
    }));
    return boxes.flatMap((a, index) =>
      boxes
        .slice(index + 1)
        .filter(
          (b) =>
            a.box.left < b.box.right &&
            b.box.left < a.box.right &&
            a.box.top < b.box.bottom &&
            b.box.top < a.box.bottom,
        )
        .map((b) => `${a.id} and ${b.id}`),
    );
  });
}
