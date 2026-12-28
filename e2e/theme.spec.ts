import { expect, type Page, test } from "@playwright/test";
import { nodes, open, openMenu, shown } from "./helpers.ts";

const theme = (page: Page) => page.locator("html").getAttribute("data-theme");
const card = (page: Page) => nodes(page).first().locator("> div");
const picker = (page: Page) => page.getByRole("combobox", { name: "Theme" });

test("canvas.THEME.1: a chosen theme changes the canvas and survives a reload", async ({
  page,
}) => {
  await open(page);
  await expect(card(page)).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await openMenu(page);
  await picker(page).selectOption("High contrast");
  const check = async () => {
    expect(await theme(page)).toBe("contrast");
    await expect(card(page)).toHaveCSS("background-color", "rgb(0, 0, 0)");
    await expect(page.locator(".react-flow__background")).toHaveCSS(
      "background-color",
      "rgb(0, 0, 0)",
    );
    await expect(page.locator(".react-flow__edge-path").first()).toHaveCSS(
      "stroke",
      "rgb(255, 255, 255)",
    );
    await expect(
      page.locator(".react-flow__arrowhead polyline").first(),
    ).toHaveCSS("fill", "rgb(255, 255, 255)");
  };
  await check();
  await page.reload();
  await shown(page, 4);
  await openMenu(page);
  await expect(picker(page)).toHaveValue("contrast");
  await check();
});

test("canvas.THEME.1: the system theme follows the device while open", async ({
  page,
}) => {
  await open(page);
  await openMenu(page);
  await expect(picker(page)).toHaveValue("system");
  expect(await theme(page)).toBe("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => theme(page)).toBe("dark");
  await page.emulateMedia({ contrast: "more" });
  await expect.poll(() => theme(page)).toBe("contrast");
  await picker(page).selectOption("Light");
  await expect.poll(() => theme(page)).toBe("light");
});
