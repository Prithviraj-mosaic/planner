import { expect, type Page, test } from "@playwright/test";
import example from "../examples/notifications.json" with { type: "json" };
import type { Plan } from "../packages/schema/src/index.ts";
import { fromMenu, newProject, nodes, shown } from "./helpers.ts";
import { fromPage } from "./places.ts";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const list = (page: Page) =>
  page.getByRole("navigation", { name: "Revisions" });
const row = (page: Page, name: string) =>
  list(page).getByRole("link", { name: new RegExp(`^${name}`) });
const changes = (page: Page) =>
  page.getByRole("complementary", { name: "Changes" });
const choice = (page: Page, name: string) =>
  page.getByRole("combobox", { name, exact: true });
const current = (page: Page) => changes(page).locator("li[aria-current]");

const first = example as Plan;
/** One of each: 1 added, 4 changed, 1 removed. */
const second: Plan = {
  ...first,
  title: "Notification system, again",
  nodes: [
    ...first.nodes,
    { id: "audit", type: "database", title: "Audit log", description: "" },
  ],
  links: first.links.map((link, index) =>
    index === 0 ? { ...link, label: "New label" } : link,
  ),
  steps: first.steps.map((step) => {
    if (step.id === "notifications.QUEUE.1") {
      return { ...step, text: `${step.text} Always.` };
    }
    return step.id === "notifications.QUEUE.2"
      ? { ...step, retired: true }
      : step;
  }),
  decisions: first.decisions.map((decision, index) =>
    index === 0 ? { ...decision, reason: "Other words" } : decision,
  ),
};

/** A plan with a revision for each version. The first one is approved. */
async function history(page: Page, versions: Plan[], name = "History") {
  const project = await newProject(page, name);
  const send = async (path: string, data: object) => {
    const answer = await page.request.post(path, { data, headers: fromPage });
    expect(answer.ok(), await answer.text()).toBe(true);
    return answer.json();
  };
  const get = async (path: string) => (await page.request.get(path)).json();
  let id = "";
  for (const [index, plan] of versions.entries()) {
    const file = { plan, comments: [] };
    if (index === 0) {
      ({ id } = await send(`/api/projects/${project}/import`, { file }));
    } else {
      const { draft } = await get(`/api/plans/${id}`);
      const saved = await page.request.put(`/api/plans/${id}/draft`, {
        data: {
          version: draft.version,
          plan: { ...plan, project: draft.plan.project },
        },
        headers: fromPage,
      });
      expect(saved.ok(), await saved.text()).toBe(true);
    }
    const { draft } = await get(`/api/plans/${id}`);
    await send(`/api/plans/${id}/revisions`, { version: draft.version });
    if (index > 0) continue;
    const { revisions } = await get(`/api/plans/${id}`);
    await send(`/api/revisions/${revisions[0].id}/approvals`, {});
  }
  return id;
}

test("history.LIST.1, history.LIST.2, history.LIST.4: revisions are listed, and choosing one shows what it changed", async ({
  page,
}) => {
  const id = await history(page, [first, second]);
  await page.goto(`/plans/${id}`);
  await shown(page, 5);
  await fromMenu(page, "Compare");
  await expect(list(page).getByRole("link")).toHaveCount(2);
  await expect(list(page).getByRole("link").first()).toContainText(
    "Revision 2",
  );
  await expect(row(page, "Revision 2")).toContainText("Not approved");
  await expect(row(page, "Revision 2")).toContainText(
    "1 added, 4 changed, 1 removed",
  );
  await expect(row(page, "Revision 2")).toHaveAttribute("aria-current", "true");
  await expect(row(page, "Revision 1")).toContainText("Approved by You");
  await expect(row(page, "Revision 1").locator("time")).toContainText(/20\d\d/);
  await expect(changes(page)).toContainText("6 changes");

  await row(page, "Revision 1").click();
  await expect(row(page, "Revision 1")).toBeFocused();
  await expect(row(page, "Revision 1")).toContainText(
    /First revision: \d+ added$/,
  );
  await expect(button(page, "0 changed")).toBeDisabled();
  await expect(button(page, "0 removed")).toBeDisabled();
  await expect(choice(page, "From")).toHaveValue("0");

  await choice(page, "From").selectOption("Revision 2");
  await expect(changes(page)).toContainText("6 changes");
  await expect(changes(page)).toContainText("Notification system");
  await expect(button(page, "1 removed")).toBeVisible();
  await expect(page).toHaveURL(/changes=1&from=2$/);
});

test("history.LIST.3: a draft that differs is at the top, and becomes a revision", async ({
  page,
}) => {
  const id = await history(page, [first]);
  await page.goto(`/plans/${id}`);
  await shown(page, 4);
  await button(page, "Add node").click();
  await page.locator(".react-flow__pane").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("c"); // At once, while the edit is being saved.
  await expect(list(page).getByRole("link").first()).toContainText("Draft");
  await expect(row(page, "Draft")).toContainText("1 added");
  await expect(changes(page)).toContainText("1 change");
  await row(page, "Revision 1").click();
  await row(page, "Draft").click();
  await expect(page).toHaveURL(/changes=draft$/);
  await button(page, "Submit").click();
  await expect(row(page, "Revision 2")).toHaveAttribute("aria-current", "true");
  await expect(row(page, "Draft")).toHaveCount(0);
});

test("history.LIST.5: a revision that cannot be loaded says so, and the others work", async ({
  page,
}) => {
  const id = await history(page, [first, second, first]);
  const { revisions } = await (
    await page.request.get(`/api/plans/${id}`)
  ).json();
  await page.route(`**/api/revisions/${revisions[2].id}`, (route) =>
    route.abort(),
  );
  await page.goto(`/plans/${id}?changes=3`);
  await expect(row(page, "Revision 1")).toContainText("Could not be loaded.");
  await expect(row(page, "Revision 2")).toContainText(
    "because revision 1 could not be loaded",
  );
  await expect(row(page, "Revision 3")).toContainText("1 added, 4 changed");
  await expect(changes(page)).toContainText("6 changes");
  await row(page, "Revision 1").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await row(page, "Revision 3").click();
  await expect(changes(page)).toContainText("6 changes");
});

test("history.OPEN.1: the revision on the start page opens its changes, and back returns", async ({
  page,
}) => {
  const name = `Opens ${Date.now()}`;
  await history(page, [first, second], name);
  await page.goto("/");
  const project = page.getByRole("region", { name });
  await project
    .getByRole("link", { name: /^Revision 2 of .* what changed$/ })
    .click();
  await expect(row(page, "Revision 2")).toHaveAttribute("aria-current", "true");
  await expect(changes(page)).toContainText("6 changes");
  await row(page, "Revision 1").click();
  await expect(row(page, "Revision 1")).toHaveAttribute("aria-current", "true");
  await page.goBack();
  await expect(project).toBeVisible();
});

test("history.OPEN.2: the address keeps the revision, and a wrong one has a way out", async ({
  page,
}) => {
  const id = await history(page, [first, second]);
  await page.goto(`/plans/${id}?changes=1`);
  await expect(row(page, "Revision 1")).toHaveAttribute("aria-current", "true");
  await page.reload();
  await expect(row(page, "Revision 1")).toHaveAttribute("aria-current", "true");
  for (const query of ["changes=9", "changes=2&from=9", "changes="]) {
    await page.goto(`/plans/${id}?${query}`);
    await expect(page.getByRole("alert")).toContainText("has no revision");
  }
  await page.getByRole("link", { name: "Open the plan" }).click();
  await expect(nodes(page)).toHaveCount(5);
  await expect(page).toHaveURL(new RegExp(`/plans/${id}$`));
});

test("history.OPEN.3: a plan with one revision opens Compare from the menu and with C", async ({
  page,
}) => {
  const id = await history(page, [first]);
  await page.goto(`/plans/${id}`);
  await shown(page, 4);
  await fromMenu(page, "Compare");
  await expect(row(page, "Revision 1")).toContainText("First revision");
  await button(page, "Show graph").click();
  await expect(changes(page)).toHaveCount(0);
  await page.keyboard.press("c");
  await expect(changes(page)).toBeVisible();
});

test("history.WORDS.1, history.WORDS.2: only the words that differ are marked, unless too much changed", async ({
  page,
}) => {
  const id = await history(page, [first, second]);
  await page.goto(`/plans/${id}?changes=2`);
  const item = (text: string) =>
    changes(page).getByRole("listitem").filter({ hasText: text });
  const step = item("notifications.QUEUE.1");
  await expect(step.locator("del")).toHaveCount(0);
  await expect(step.locator("ins")).toHaveText(/^\s*Always\.$/);
  await expect(step.locator("ins")).toHaveCSS(
    "text-decoration-line",
    "underline",
  );
  await expect(item("Other words").locator("del")).toHaveCSS(
    "text-decoration-line",
    "line-through",
  );
  await expect(item("Other words").locator("ins")).toHaveText("Other words");
});

test("history.GROUP.1, history.GROUP.2: changes are grouped, counted and filtered", async ({
  page,
}) => {
  const id = await history(page, [first, second]);
  await page.goto(`/plans/${id}?changes=2`);
  const titles = changes(page).getByRole("heading", { level: 3 });
  await expect(titles.first()).toHaveText("The plan itself1");
  await expect(titles.last()).toHaveText("Decisions1");
  await expect(titles.filter({ hasText: "Links" })).toHaveText("Links1");
  const queue = changes(page)
    .getByRole("region")
    .filter({ hasText: "notifications.QUEUE.1" });
  await expect(queue.getByRole("listitem")).toHaveCount(2);

  await button(page, "4 changed").click();
  await expect(button(page, "4 changed")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(changes(page).getByRole("listitem")).toHaveCount(2);
  await button(page, "1 added").click();
  await button(page, "1 removed").click();
  await expect(changes(page)).toContainText("All changes are hidden.");
  await button(page, "1 added").click();
  await expect(changes(page).getByRole("listitem")).toHaveText(/Audit log/);
});

test("history.WALK.1, history.WALK.2: Previous and Next go through the changes and move the graph", async ({
  page,
}) => {
  const id = await history(page, [first, second]);
  await page.goto(`/plans/${id}?changes=2`);
  await expect(changes(page)).toContainText("6 changes");
  const status = changes(page).getByRole("status");
  const middle = async (selector: string) => {
    const box = await page.locator(selector).first().boundingBox();
    const canvas = await page.getByRole("main").boundingBox();
    if (!box || !canvas) return 9999;
    const x = box.x + box.width / 2 - canvas.x - canvas.width / 2;
    const y = box.y + box.height / 2 - canvas.y - canvas.height / 2;
    return Math.max(Math.abs(x), Math.abs(y));
  };
  await button(page, "Next").focus();
  const seen: string[] = [];
  for (let place = 1; place <= 6; place++) {
    await page.keyboard.press("Enter");
    await expect(status).toHaveText(`${place} of 6`);
    await expect(current(page)).toHaveCount(1);
    await expect(current(page)).toBeInViewport();
    const key = (await current(page).getAttribute("data-change")) ?? "";
    seen.push(key.split(":")[0] ?? "");
    const target = key.slice(key.indexOf(":") + 1);
    if (key.startsWith("step:")) {
      await expect
        .poll(() => middle(`[data-step="${target}"]`))
        .toBeLessThan(20);
    }
    if (key.startsWith("node:") || key.startsWith("link:")) {
      const kind = key.startsWith("node:") ? "node" : "edge";
      const selector = `.react-flow__${kind}[data-id="${target}"]`;
      await expect(page.locator(selector)).toHaveClass(/selected/);
      await expect.poll(() => middle(selector)).toBeLessThan(20);
    }
  }
  expect([...seen].sort()).toEqual([
    "decision",
    "link",
    "node",
    "plan",
    "step",
    "step",
  ]);
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("1 of 6");
  await button(page, "Previous").press("Enter");
  await expect(status).toHaveText("6 of 6");
  await button(page, "1 added").click();
  await button(page, "4 changed").click();
  await button(page, "Next").click();
  await expect(status).toHaveText("1 of 1");
});

test("history.PHONE.1: Compare can be used at 320 pixels", async ({ page }) => {
  const id = await history(page, [first, second]);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/plans/${id}?changes=2`);
  await expect(changes(page)).toContainText("6 changes");
  const outside = await page
    .locator("button, a, select, li, h3, p")
    .evaluateAll(
      (all) =>
        all
          .filter((one) => !one.closest(".react-flow"))
          .map((one) => one.getBoundingClientRect())
          .filter(
            ({ left, right, width }) =>
              width > 0 && (left < 0 || right > innerWidth),
          ).length,
    );
  expect(outside).toBe(0);
  await row(page, "Revision 1").click();
  await row(page, "Revision 2").click();
  await button(page, "Next").click();
  await button(page, "1 removed").click();
  await expect(changes(page).getByRole("status")).toHaveText("1 of 5");
});
