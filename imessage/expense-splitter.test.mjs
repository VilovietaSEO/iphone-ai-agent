import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { expenseSplitterSchema, splitExpenses } from "./expense-splitter.mjs";
import { writeMessageAttachment } from "./write-message-attachment.mjs";

const initial = {
  title: "Weekend expenses",
  currency: "USD",
  people: ["Robin", "Casey", "Jamie"],
  expenses: [
    { description: "Lunch", minorUnits: 1001, paidBy: 0, splitAmong: [2, 0, 1] },
    { description: "Taxi", minorUnits: 500, paidBy: 2, splitAmong: [1] },
  ],
};

test("minor units settle exactly with stable rounding and a payer outside the split", () => {
  assert.deepEqual(splitExpenses(initial.people, initial.expenses), {
    total: 1501,
    balances: [667, -834, 167],
    payments: [{ from: 1, to: 0, amount: 667 }, { from: 1, to: 2, amount: 167 }],
  });
  assert.equal(expenseSplitterSchema.safeParse(initial).success, true);
  for (const expense of [
    { ...initial.expenses[0], splitAmong: [1, 1] },
    { ...initial.expenses[0], paidBy: 3 },
    { ...initial.expenses[0], minorUnits: 100.1 },
    { ...initial.expenses[0], splitAmong: [] },
  ]) assert.equal(expenseSplitterSchema.safeParse({ ...initial, expenses: [expense] }).success, false);
  assert.equal(expenseSplitterSchema.safeParse({ ...initial, people: ["Robin", "robin"] }).success, false);
});

test("the private HTML attachment lets people edit, add and remove costs offline", async t => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (!existsSync(chrome) && !existsSync(chromium.executablePath())) return t.skip("No Chromium browser installed.");
  const browser = await chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {});
  t.after(() => browser.close());
  const directory = await mkdtemp(join(tmpdir(), "iphone-expense-"));
  t.after(() => rm(directory, { recursive: true }));
  const safePayload = {
    ...initial,
    title: "Weekend <script>globalThis.invalid = true</script>",
    people: ["Robin", "Casey", "Jamie <img src=https://example.invalid/x>"],
  };
  const path = await writeMessageAttachment(directory, {
    title: "Weekend expenses", format: "html", expenseSplitter: safePayload,
  });
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const page = await browser.newPage({ viewport: { width: 390, height: 820 }, offline: true, locale: "en-US" });
  page.setDefaultTimeout(4000);
  const requests = [];
  page.on("request", request => requests.push(request.url()));
  await page.setContent(await readFile(path, "utf8"));
  assert.equal(await page.locator("#total").textContent(), "USD 15.01");
  assert.match(await page.locator("#settlements").textContent(), /Casey pays Robin USD\s6\.67/u);
  assert.equal(await page.locator("img").count(), 0);
  assert.equal(await page.evaluate(() => globalThis.invalid), undefined);
  await page.locator(".expense").first().getByRole("checkbox", { name: /Jamie/ }).uncheck();
  assert.match(await page.locator("#settlements").textContent(), /Casey pays Robin USD\s5\.00/u);
  await page.getByRole("button", { name: "Add expense" }).click();
  assert.match(await page.locator("#error").textContent(), /positive amount/u);
  await page.locator(".expense").last().getByLabel("Amount").fill("9,00");
  assert.equal(await page.locator("#total").textContent(), "USD 24.01");
  await page.getByRole("button", { name: "Remove expense" }).last().click();
  assert.equal(await page.locator("#total").textContent(), "USD 15.01");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.deepEqual(requests, []);
  const preview = await browser.newPage({ javaScriptEnabled: false, locale: "en-US" });
  await preview.setContent(await readFile(path, "utf8"));
  assert.match(await preview.locator("#settlements").textContent(), /Casey pays Robin USD\s6\.67/u);
  assert.equal(await preview.getByRole("button", { name: "Add expense" }).isVisible(), false);
});
