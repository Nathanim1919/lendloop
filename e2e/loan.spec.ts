import { expect, test, type Page } from "@playwright/test";
import { BORROWER, LENDER, signIn } from "./users";

const row = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });

async function listTool(page: Page, name: string) {
  await page.goto("/tools/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Category").selectOption("power_tools");
  await page.getByRole("button", { name: "List this tool" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

async function removeTool(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove this tool" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("two neighbors complete a loan and see each other's changes live", async ({ browser }) => {
  const toolName = `Test sander ${Date.now()}`;
  const lender = await (await browser.newContext()).newPage();
  const borrower = await (await browser.newContext()).newPage();
  await Promise.all([signIn(lender, LENDER), signIn(borrower, BORROWER)]);

  await test.step("the lender lists a tool", () => listTool(lender, toolName));
  const toolUrl = lender.url();

  // Both dashboards stay open from here on, and are never reloaded.
  await lender.goto("/dashboard");
  const waiting = await borrower.context().newPage();
  await waiting.goto("/dashboard");

  await test.step("the borrower finds it and asks for today", async () => {
    await borrower.goto("/tools");
    await borrower.getByRole("link", { name: toolName }).click();
    await expect(borrower.getByRole("heading", { name: toolName })).toBeVisible();
    await borrower.getByRole("grid").getByRole("button", { disabled: false }).first().click();
    await borrower.getByRole("button", { name: "Ask to borrow" }).click();
    await expect(borrower.getByText("Request sent.")).toBeVisible();
  });

  await test.step("the request appears for the lender, who approves it", async () => {
    await expect(row(waiting, toolName)).toContainText("Waiting for approval");
    await row(lender, "For Ben Test").filter({ hasText: toolName })
      .getByRole("button", { name: "Approve" })
      .click();
  });

  await test.step("the borrower sees the approval", async () => {
    await expect(row(waiting, toolName)).toContainText("Due today");
    await expect(row(waiting, toolName).getByRole("button")).toHaveCount(0);
  });

  await test.step("the lender marks it returned, and the borrower sees it", async () => {
    await row(lender, "To Ben Test").filter({ hasText: toolName })
      .getByRole("button", { name: "Mark returned" })
      .click();
    await expect(row(waiting, toolName)).toContainText("Returned");
  });

  await test.step("the lender removes the listing", async () => {
    await removeTool(lender, toolUrl);
    await borrower.goto(toolUrl);
    await expect(borrower.getByText("This tool is no longer listed.")).toBeVisible();
  });
});

test("signed-in pages fit a phone, and the borrower cannot open admin", async ({ browser }) => {
  const page = await (
    await browser.newContext({ viewport: { width: 375, height: 740 } })
  ).newPage();
  await signIn(page, BORROWER);
  for (const [path, heading] of [
    ["/tools", "Tools to borrow"],
    ["/tools/new", "Lend a tool"],
    ["/dashboard", "Dashboard"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
  }
  await page.goto("/admin");
  await expect(page.getByText("This page is for admins.")).toBeVisible();
});

test("home page tools ask a visitor to sign in, and open for a neighbor", async ({ browser }) => {
  const toolName = `Test level ${Date.now()}`;
  const lender = await (await browser.newContext()).newPage();
  await signIn(lender, LENDER);
  await listTool(lender, toolName);

  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  const tool = page.getByRole("main").getByRole("listitem").filter({ hasText: toolName });
  await tool.getByRole("button", { name: "sign in to see it" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  await signIn(page, BORROWER);
  await tool.getByRole("link").click();
  await expect(page).toHaveURL(/\/tools\/[a-z0-9]+$/);
  await expect(page.getByRole("button", { name: "Ask to borrow" })).toBeVisible();
  await removeTool(lender, lender.url());
});

test("a visitor can switch theme, and it is remembered", async ({ browser }) => {
  const page = await (await browser.newContext({ colorScheme: "dark" })).newPage();
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const [light, dark] = ["rgb(245, 246, 241)", "rgb(18, 24, 21)"];
  const button = page.getByRole("button", { name: "Switch between light and dark" });

  await page.goto("/");
  expect(await background(), "follows the computer at first").toBe(dark);
  await expect(async () => {
    await button.click();
    expect(await background()).toBe(light);
  }).toPass();
  await page.reload();
  expect(await background(), "remembered after a reload").toBe(light);
});
