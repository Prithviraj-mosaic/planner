import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import example from "../examples/notifications.json" with { type: "json" };
import { connectFolder } from "./asProgram.ts";
import { newProject, openMenu, shown } from "./helpers.ts";
import { fromPage } from "./places.ts";

let root: string;
test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "planner-traced-"));
  execFileSync("git", ["init", "-q", root]);
});
test.afterEach(() => rm(root, { recursive: true, force: true }));

const put = (path: string, text: string) => writeFile(join(root, path), text);

const id = (name: string) => `notifications.${name}`;
const code = (name: string, body: string) =>
  `// ${id(name)}\nexport const step = () => ${body};\n`;

/** Opens the example, approved, in a project that is connected to a folder. */
async function openApproved(page: Page, baseURL = "") {
  const project = await newProject(page);
  const testReports = ["junit.xml"];
  await put("planner.json", JSON.stringify({ project, testReports }));
  await connectFolder(baseURL, project, root);
  const imported = await page.request.post(`/api/projects/${project}/import`, {
    data: { file: { plan: example, comments: [] } },
    headers: fromPage,
  });
  await page.goto(`/plans/${(await imported.json()).id}`);
  await shown(page, example.nodes.length);
  await page.getByRole("button", { name: "Submit" }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  const about = page.getByRole("region", { name: "Repository" });
  await expect(about).toContainText("Revision 1 is saved there.");
}

/** Collects what the page asks the browser to open. No editor starts here. */
async function links(page: Page) {
  const asked: string[] = [];
  const browser = await page.context().newCDPSession(page);
  browser.on("Page.frameRequestedNavigation", ({ url }) => asked.push(url));
  await browser.send("Page.enable");
  return asked;
}

test("trace.VIEW.1: the example shows all five states, with links to the code", async ({
  page,
  baseURL,
}) => {
  await openApproved(page, baseURL);
  expect(
    await readFile(join(root, ".plans", "notifications.yaml"), "utf8"),
  ).toContain("signature:");

  await put("accepted.ts", code("ACCESS.1", "1"));
  await put("changed.ts", code("ACCESS.2", "2"));
  await put("tested.ts", code("PUBLISH.1", "3"));
  await put("tagged.ts", code("PUBLISH.2", "{}"));
  const passed = `<testcase name="${id("PUBLISH.1")}: works"/>`;
  await put("junit.xml", `<testsuites>${passed}</testsuites>`);
  await page.reload();
  await shown(page, example.nodes.length);

  const outline = page.getByRole("navigation", { name: "Outline" });
  const built = page.getByRole("region", { name: "Code" });
  for (const name of ["ACCESS.1", "ACCESS.2"]) {
    await outline.getByRole("button", { name: id(name) }).click();
    await built.getByRole("button", { name: "Accept this code" }).click();
    await expect(built).toContainText("Accepted");
  }
  await put("changed.ts", code("ACCESS.2", "20"));
  await page.reload();
  await shown(page, example.nodes.length);
  const states = {
    "ACCESS.1": "Accepted",
    "ACCESS.2": "Needs review",
    "PUBLISH.1": "Tested",
    "PUBLISH.2": "Tagged",
    "PUBLISH.3": "Planned",
  };
  for (const [name, state] of Object.entries(states)) {
    await outline.getByRole("button", { name: id(name) }).click();
    await expect(page.locator(`[data-step="${id(name)}"]`)).toContainText(
      state,
    );
    await expect(built).toContainText(state);
  }
  await outline.getByRole("button", { name: id("ACCESS.2") }).click();
  await expect(built).toContainText("() => 20");
  await expect(
    built.getByRole("link", { name: "changed.ts:1" }),
  ).toHaveAttribute("href", /^vscode:\/\/file\/.+\/changed\.ts:1$/);
});

test("editor.OPEN.1, editor.OPEN.2, editor.OPEN.3, editor.OPEN.4, editor.OPEN.5: a double-click or the O key opens the code of a step", async ({
  page,
  baseURL,
}) => {
  await openApproved(page, baseURL);
  await put("send.ts", `\n\n${code("ACCESS.1", "1")}`);
  await put("send.test.ts", `test("${id("ACCESS.1")}: works", () => {});\n`);
  await page.reload();
  await shown(page, example.nodes.length);
  const outline = page.getByRole("navigation", { name: "Outline" });
  const inOutline = outline.getByRole("button", { name: id("ACCESS.1") });
  const onCanvas = page
    .locator(`[data-step="${id("ACCESS.1")}"]`)
    .getByRole("button", { name: id("ACCESS.1") });
  const asked = await links(page);
  const code1 = /^vscode:\/\/file\/.+\/send\.ts:3$/;

  // One click selects, and opens nothing.
  await inOutline.click();
  await expect(onCanvas).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(600); // The canvas moves to the step.
  expect(asked).toEqual([]);

  const canvas = page.locator(".react-flow__viewport");
  const before = await canvas.getAttribute("style");
  await page.getByRole("button", { name: "Hide side panel" }).click();
  await onCanvas.dblclick();
  await expect.poll(() => asked).toEqual([expect.stringMatching(code1)]);
  await page.waitForTimeout(300);
  expect(await canvas.getAttribute("style")).toBe(before);
  // The test names it too, so the panel opens to show both places.
  const built = page.getByRole("region", { name: "Code" });
  await expect(built.getByRole("link")).toHaveText([
    "send.ts:3",
    "send.test.ts:1",
  ]);

  // The browser now asks whether to start the editor, and takes every click
  // until it is answered. So each of the others gets a tab of its own.
  const newTab = async () => {
    const tab = await page.context().newPage();
    const asked = await links(tab);
    await tab.goto(page.url());
    const steps = tab.getByRole("navigation", { name: "Outline" });
    const step = (name: string) =>
      steps.getByRole("button", { name: id(name) });
    return {
      tab,
      asked: () => asked.filter((url) => /^vscode/.test(url)),
      step,
    };
  };
  // The code is still being read here, so this also has to wait for it.
  const second = await newTab();
  await second.step("ACCESS.1").dblclick();
  await expect.poll(second.asked).toEqual([expect.stringMatching(code1)]);

  const third = await newTab();
  await third.step("ACCESS.1").click();
  await third.tab.keyboard.press("o");
  await expect.poll(third.asked).toEqual([expect.stringMatching(code1)]);

  // A step that no code names says so.
  const fourth = await newTab();
  await fourth.step("PUBLISH.3").dblclick();
  const why = fourth.tab.getByRole("alert");
  await expect(why).toHaveText(`No code names ${id("PUBLISH.3")} yet.`);
  await fourth.step("ACCESS.1").click();
  await expect(why).toBeHidden();
  expect(fourth.asked()).toEqual([]);
});

test("editor.CHOICE.1, editor.CHOICE.2, editor.CHOICE.3: code opens in the editor that was chosen", async ({
  page,
  baseURL,
}) => {
  await openApproved(page, baseURL);
  await put("send.ts", code("ACCESS.1", "1"));
  await page.reload();
  await shown(page, example.nodes.length);
  const outline = page.getByRole("navigation", { name: "Outline" });
  const step = outline.getByRole("button", { name: id("ACCESS.1") });
  await step.click();
  const place = page
    .getByRole("region", { name: "Code" })
    .getByRole("link", { name: "send.ts:1" });
  await expect(place).toHaveAttribute("title", "Open in VS Code");

  const editor = page.getByRole("combobox", { name: "Code editor" });
  await openMenu(page);
  await expect(editor).toHaveValue("vscode");
  await editor.selectOption("VS Code Insiders");
  await expect(place).toHaveAttribute("href", /^vscode-insiders:/);
  await editor.selectOption("Another editor");
  const link = page.getByLabel("Link that opens your editor");
  await link.fill("https://example.com/{path}:{line}");
  await link.press("Enter");
  await expect(link).toHaveAccessibleDescription(/opens a website/);
  await expect(place).toHaveAttribute("href", /^vscode-insiders:/);
  await link.fill("cursor://file/{path}:{line}");
  await link.press("Enter");
  await expect(place).toHaveAttribute("title", "Open in cursor");

  await page.reload();
  await shown(page, example.nodes.length);
  const asked = await links(page);
  await step.dblclick();
  await expect
    .poll(() => asked)
    .toEqual([expect.stringMatching(/^cursor:\/\/file\/.+\/send\.ts:1$/)]);
  await openMenu(page);
  await expect(link).toHaveValue("cursor://file/{path}:{line}");
});
