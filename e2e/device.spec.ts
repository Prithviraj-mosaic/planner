import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { devices, expect, test } from "@playwright/test";
import { open, openMenu } from "./helpers.ts";

test("auth.DEVICE.1, editor.OPEN.6: a phone is added and removed on the start page", async ({
  browser,
}, info) => {
  test.slow(); // It starts a second planner, with a new database.
  const folder = info.outputPath("data");
  const server = spawn(process.execPath, ["e2e/networkServer.ts", folder], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    const [printed] = await once(server.stdout, "data");
    const url = String(printed).trim();
    const { secret } = JSON.parse(
      await readFile(join(folder, "running.json"), "utf8"),
    );
    const answer = await fetch(`${url}/api/local/sign-in-link`, {
      method: "POST",
      headers: { "x-planner-secret": secret },
    });
    const { token } = (await answer.json()) as { token: string };
    const signedOut = { storageState: { cookies: [], origins: [] } };
    const computer = await (await browser.newContext(signedOut)).newPage();
    await computer.goto(`${url}/sign-in#${token}`);
    const list = computer.getByRole("region", { name: "Phones" });
    await list.getByRole("button", { name: "Add a phone" }).click();
    const address = await list.locator("pre").textContent();
    expect(address).toMatch(/^http:\/\/127\.0\.0\.2:\d+\/sign-in#\w{10}$/);

    // auth.DEVICE.2: it is the same address for every device.
    const tablet = await (await browser.newContext(signedOut)).newPage();
    await tablet.goto(address ?? "");
    await expect(tablet.getByRole("region", { name: "Phones" })).toBeVisible();

    // editor.OPEN.6: the code is not on this device, so it says so.
    await open(tablet, new URL(address ?? "").origin);
    await tablet
      .getByRole("navigation", { name: "Outline" })
      .getByRole("button", { name: "notifications.ACCESS.1" })
      .dblclick();
    await expect(tablet.getByRole("alert")).toHaveText(
      "Code opens only on the computer that runs planner.",
    );
    await openMenu(tablet);
    await expect(tablet.getByRole("combobox", { name: "Theme" })).toBeVisible();
    await expect(
      tablet.getByRole("combobox", { name: "Code editor" }),
    ).toHaveCount(0);
    await tablet.context().close();
    await list.getByRole("button", { name: "Add a phone" }).click();
    await expect(list.locator("pre")).toHaveText(address ?? "");

    const phone = await (
      await browser.newContext({ ...devices["Pixel 7"], ...signedOut })
    ).newPage();
    await phone.goto(address ?? "");
    const own = phone.getByRole("region", { name: "Phones" });
    await expect(own).toContainText("Android phone, Chrome (this device)");
    await expect(own.getByRole("button", { name: "Add a phone" })).toBeHidden();

    // The computer notices it without a reload.
    await expect(list.getByRole("status")).toContainText("is signed in");
    await expect(list.getByText("Android phone, Chrome")).toBeVisible();
    await phone.reload();
    await expect(own).toBeVisible();

    computer.on("dialog", (dialog) => dialog.accept());
    await list
      .getByRole("button", { name: "Remove Android phone, Chrome" })
      .click();
    await expect(list.getByText("Android phone, Chrome")).toHaveCount(0);
    await phone.goto(address ?? "");
    await expect(phone.getByText("Sign in from the terminal")).toBeVisible();
  } finally {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
    await rm(folder, { recursive: true, force: true });
  }
});

test("auth.DEVICE.1: without --lan, the start page says how to add a phone", async ({
  page,
}) => {
  await page.goto("/");
  const list = page.getByRole("region", { name: "Phones" });
  await expect(list).toContainText("--lan");
  await expect(list.getByRole("button", { name: "Add a phone" })).toHaveCount(
    0,
  );
});
