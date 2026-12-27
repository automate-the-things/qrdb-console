// Copyright (c) 2026 Jeremy Hahn
// Copyright (c) 2026 Automate The Things, LLC
//
// This file is part of qrdb-console.
//
// qrdb-console is dual-licensed:
//
// 1. GNU Affero General Public License v3.0 (AGPL-3.0)
//    See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html
//
// 2. Commercial License
//    Contact licensing@automatethethings.com for commercial licensing options.

// What a transaction condition may compare with: a number property needs a
// whole number that JavaScript holds exactly, a Value may be blank, a key may
// not. An outcome on the page always belongs to the last run.

import type { Locator, Page } from "@playwright/test";
import {
  test,
  expect,
  secondLaunchEmbeddedState,
  injectError,
} from "./fixtures/wails-mock.ts";

const NUMBER_TEXT = "Enter a whole number, 0 or more.";

/** Records every request TransactionBinding.Execute gets, then runs the mock's own. */
async function recordExecute(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __txnRequests: unknown[];
      go: { main: { TransactionBinding: { Execute: (...args: unknown[]) => Promise<unknown> } } };
    };
    w.__txnRequests = [];
    const binding = w.go.main.TransactionBinding;
    const original = binding.Execute;
    binding.Execute = (...args: unknown[]) => {
      w.__txnRequests.push(JSON.parse(JSON.stringify(args)));
      return original(...args);
    };
  });
}

/** The recorded calls, each as its JSON text. */
async function sentRequests(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as unknown as { __txnRequests: unknown[] }).__txnRequests.map((r) => JSON.stringify(r)),
  );
}

/** Opens Transactions with one condition and one success operation. */
async function openWithCondition(page: Page, key: string): Promise<Locator> {
  await page.goto("/");
  await page.locator("aside").getByText("txn-db").click();
  await page
    .getByRole("tablist", { name: "Database tools" })
    .getByText("Transactions", { exact: true })
    .click();
  const conditions = page.getByTestId("txn-conditions");
  await conditions.getByRole("button", { name: "Add condition" }).click();
  await conditions.getByLabel("Key", { exact: true }).fill(key);
  const success = page.getByTestId("txn-success");
  await success.getByRole("button", { name: "Add op" }).click();
  await success.getByLabel("Key", { exact: true }).fill("written");
  return conditions;
}

test.describe("Transaction compare values", () => {
  test.use({
    mockState: {
      ...secondLaunchEmbeddedState,
      databases: [{ name: "txn-db", backend: "pebble", status: "open" }],
    },
  });

  test.beforeEach(async ({ page }) => {
    await recordExecute(page);
  });

  test("a blank number cannot be run, and is a hint until something is typed", async ({ page }) => {
    const conditions = await openWithCondition(page, "k");

    await expect(page.getByRole("button", { name: "Execute transaction" })).toBeDisabled();
    await expect(conditions.getByText(NUMBER_TEXT)).toBeVisible();
    await expect(conditions.getByRole("alert")).toHaveCount(0);
    expect(await sentRequests(page)).toEqual([]);
  });

  for (const wrong of ["-1", "9007199254740993", "1.5"]) {
    test(`${wrong} is refused with a field error`, async ({ page }) => {
      const conditions = await openWithCondition(page, "k");
      await conditions.getByLabel("Expected value").fill(wrong);

      await expect(conditions.getByRole("alert")).toHaveText(NUMBER_TEXT);
      await expect(page.getByRole("button", { name: "Execute transaction" })).toBeDisabled();
      expect(await sentRequests(page)).toEqual([]);
    });
  }

  test("0 is accepted and sent as the number 0", async ({ page }) => {
    const conditions = await openWithCondition(page, "k");
    await conditions.getByLabel("Expected value").fill("0");
    await page.getByRole("button", { name: "Execute transaction" }).click();

    await expect(page.getByTestId("txn-outcome")).toBeVisible();
    const sent = await sentRequests(page);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/"version":0[,}]/);
  });

  test("a Value condition may compare with an empty value", async ({ page }) => {
    const conditions = await openWithCondition(page, "k");
    await conditions.getByLabel("Property").selectOption({ label: "Value" });
    await expect(conditions.getByText(NUMBER_TEXT)).toHaveCount(0);
    await page.getByRole("button", { name: "Execute transaction" }).click();

    await expect(page.getByTestId("txn-outcome")).toBeVisible();
    const sent = await sentRequests(page);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('"key":"k"');
    expect(sent[0]).toMatch(/"value":""/);
  });

  test("a blank condition key is refused", async ({ page }) => {
    const conditions = await openWithCondition(page, "  ");
    await conditions.getByLabel("Expected value").fill("0");
    await page.getByRole("button", { name: "Execute transaction" }).click();

    await expect(page.getByText("Every condition needs a key.")).toBeVisible();
    expect(await sentRequests(page)).toEqual([]);
  });

  test("a run that fails leaves no outcome of the run before it", async ({ page }) => {
    const conditions = await openWithCondition(page, "k");
    await conditions.getByLabel("Expected value").fill("0");
    const run = page.getByRole("button", { name: "Execute transaction" });
    await run.click();
    await expect(page.getByTestId("txn-outcome")).toBeVisible();

    await injectError(page, "TransactionBinding.Execute", "txn: the store is read-only");
    await run.click();

    await expect(page.getByText("txn: the store is read-only")).toBeVisible();
    await expect(page.getByTestId("txn-outcome")).toHaveCount(0);
  });
});
