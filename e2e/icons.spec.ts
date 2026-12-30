import { expect, type Locator, type Page, test } from "@playwright/test";
import example from "../examples/notifications.json" with { type: "json" };
import { newProject, shown } from "./helpers.ts";
import { fromPage } from "./places.ts";

const LONG = "A project with a name that is far too long for one row ".repeat(
  3,
);

/** A project with a plan to archive, "Approved", and one to delete, "New". */
async function home(page: Page, name: string): Promise<Locator> {
  const id = await newProject(page, name);
  for (const title of ["Approved", "New"]) {
    const feature = title.toLowerCase();
    const steps = example.steps.map((step) => ({
      ...step,
      id: step.id.replace(/^[^.]+/, feature),
    }));
    const plan = { ...example, title, feature, steps };
    const response = await page.request.post(`/api/projects/${id}/import`, {
      data: { file: { plan, comments: [] } },
      headers: fromPage,
    });
    expect(response.ok()).toBe(true);
    if (title === "New") continue;
    await page.goto(`/plans/${(await response.json()).id}`);
    await shown(page, 4);
    await page.getByRole("button", { name: "Submit" }).click();
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByText("Revision 1, approved by You")).toBeVisible();
  }
  await page.goto("/");
  const project = page.getByRole("region", { name: name.trim() });
  await expect(project.getByRole("listitem")).toHaveCount(2);
  return project;
}

const alone = (name: string) => [
  `Rename project ${name}`,
  `Delete project ${name}`,
  "Archive Approved",
  "Delete New",
];

test("icons.HOME.1, icons.HOME.2, icons.HOME.3: main actions keep their text, the others show an icon and say what they do", async ({
  page,
}) => {
  const name = `Icons ${Date.now()}`;
  const project = await home(page, name);
  const button = (label: string) =>
    project.getByRole("button", { name: label, exact: true });
  for (const label of ["New plan", "Import"]) {
    await expect(button(label)).toHaveText(label);
    await expect(button(label).locator("svg")).toHaveCount(1);
  }
  const create = page.getByRole("button", { name: "Create project" });
  await expect(create).toHaveText("Create project");
  await expect(create.locator("svg")).toHaveCount(1);
  for (const label of alone(name)) {
    await expect(button(label)).toHaveText("");
    await expect(button(label)).toHaveAttribute("title", label);
    await expect(button(label).locator("svg")).toHaveCount(1);
  }
  const heading = await project.getByRole("heading").boundingBox();
  const pencil = await button(`Rename project ${name}`).boundingBox();
  const gap = (pencil?.x ?? 0) - (heading?.x ?? 0) - (heading?.width ?? 0);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(12);

  await button(`Rename project ${name}`).focus();
  await page.keyboard.press("Enter");
  await expect(project.getByLabel("Project name")).toHaveValue(name);

  page.on("dialog", (dialog) => dialog.accept());
  await button("Archive Approved").focus();
  await page.keyboard.press("Enter");
  await project.getByText("Archived (1)").click();
  await expect(button("Restore Approved")).toHaveText("Restore");
  await expect(button("Restore Approved").locator("svg")).toHaveCount(1);
});

test("icons.HOME.4, icons.HOME.5: icon buttons are large, have a border only when pointed at, and line up the labels", async ({
  page,
}) => {
  const name = `Lines ${Date.now()}`;
  const project = await home(page, name);
  const clear = "rgba(0, 0, 0, 0)";
  for (const label of alone(name)) {
    const button = project.getByRole("button", { name: label, exact: true });
    const box = await button.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(36);
    expect(box?.height).toBeGreaterThanOrEqual(36);
    await expect(button).toHaveCSS("border-top-color", clear);
    await button.hover();
    await expect(button).not.toHaveCSS("border-top-color", clear);
  }
  const ends = await project
    .getByText(/^(Revision 1|Not submitted yet)$/)
    .evaluateAll((all) =>
      all.map((one) => Math.round(one.getBoundingClientRect().right)),
    );
  expect(ends).toHaveLength(2);
  expect(ends[0]).toBe(ends[1]);
});

test("icons.HOME.6: saying no to the question changes nothing", async ({
  page,
}) => {
  const name = `Asks ${Date.now()}`;
  const project = await home(page, name);
  const questions: string[] = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    return dialog.dismiss();
  });
  for (const label of alone(name).slice(1)) {
    await project.getByRole("button", { name: label, exact: true }).click();
  }
  expect(questions).toEqual([
    expect.stringContaining(`Delete "${name}"`),
    expect.stringContaining('Archive "Approved"'),
    expect.stringContaining('Delete "New"'),
  ]);
  await page.reload();
  await expect(project.getByRole("listitem")).toHaveCount(2);
});

test("icons.HOME.7: every button can be reached at 320 pixels, also with a long project name", async ({
  page,
}) => {
  const project = await home(page, `${LONG}${Date.now()}`);
  for (const width of [320, 768, 1024]) {
    await page.setViewportSize({ width, height: 700 });
    const outside = await page
      .locator("button, input:visible")
      .evaluateAll(
        (all) =>
          all
            .map((one) => one.getBoundingClientRect())
            .filter(
              ({ left, right, width }) =>
                width > 0 && (left < 0 || right > innerWidth),
            ).length,
      );
    expect(outside).toBe(0);
    for (const button of await project.getByRole("button").all()) {
      await button.click({ trial: true });
    }
  }
});

test("icons.SET.1: icons have the color of the text in every theme", async ({
  page,
}) => {
  const project = await home(page, `Themes ${Date.now()}`);
  const seen = new Set<string>();
  for (const theme of ["Light", "Dark", "High contrast"]) {
    await page.getByRole("combobox", { name: "Theme" }).selectOption(theme);
    const icon = project.getByRole("button").first().locator("svg");
    const text = await project
      .getByRole("heading")
      .evaluate((one) => getComputedStyle(one).color);
    await expect(icon).toHaveCSS("stroke", text);
    seen.add(text);
  }
  expect(seen.size).toBeGreaterThan(1);
});
