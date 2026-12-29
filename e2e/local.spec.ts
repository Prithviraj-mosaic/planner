import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { address } from "./places.ts";

test("agent.LOCAL.1: the address opens at once, and an old sign-in link goes there", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("planner");
  const name = `Local ${crypto.randomUUID()}`;
  await page.getByLabel("Project name").fill(name);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("region", { name })).toBeVisible();
  expect(await context.cookies()).toEqual([]);

  await page.goto("/sign-in#from-before");
  await expect(page.getByRole("region", { name })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");
});

test("agent.CONNECT.6: the start page says nothing about tokens or signing in", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByLabel("Project name")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(
    /token|sign in|add a phone|device/i,
  );
});

test("agent.LOCAL.3: another website cannot change, read or show the planner", async ({
  page,
}) => {
  const website = createServer((_, response) => {
    response.setHeader("content-type", "text/html");
    response.end("<p>Another website</p>");
  });
  await new Promise<void>((resolve) => {
    website.listen(0, "127.0.0.1", resolve);
  });
  try {
    const { port } = website.address() as AddressInfo;
    await page.goto(`http://localhost:${port}/`);
    const name = `Foreign ${crypto.randomUUID()}`;
    const read = await page.evaluate(
      async ([to, name]) => {
        // Sent without asking the server first, as a form would be.
        const body = JSON.stringify({ name });
        await fetch(`${to}/api/projects`, {
          method: "POST",
          mode: "no-cors",
          body,
        }).catch(() => {});
        return fetch(`${to}/api/projects`).then(
          () => true,
          () => false,
        );
      },
      [address, name],
    );
    expect(read).toBe(false);

    const shown = page.waitForEvent("frameattached");
    await page.evaluate((to) => {
      const frame = document.createElement("iframe");
      frame.src = to;
      document.body.append(frame);
    }, address);
    const frame = await shown;
    await page.waitForTimeout(1000);
    // The browser can show its own message there instead.
    await expect(frame.getByLabel("Project name")).toHaveCount(0);

    await page.goto(address);
    await expect(page.getByLabel("Project name")).toBeVisible();
    await expect(page.getByRole("region", { name })).toHaveCount(0);
  } finally {
    website.closeAllConnections();
    website.close();
  }
});
