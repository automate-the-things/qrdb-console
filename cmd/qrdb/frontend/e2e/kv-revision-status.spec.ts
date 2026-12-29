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

// The KV explorer's revision status: a store without revisions disables every
// control that needs one, and a revision that could not be read is a fault
// with a message, not a store without revisions.

import type { Page } from "@playwright/test";
import { test, expect, secondLaunchEmbeddedState, injectError, clearError, holdCall, heldCallCount, releaseCall } from "./fixtures/wails-mock.ts";
import { webTest } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 10_000;
const CURRENT_REVISION = "MVCCBinding.CurrentRevision";
const NO_HISTORY = "This database's store keeps no revision history";

async function openDatabase(page: Page, name: string): Promise<void> {
  await page.locator("aside").getByText(name, { exact: true }).click();
  await expect(page.locator(".breadcrumbs").getByText(name, { exact: false })).toBeVisible({ timeout: LOAD_TIMEOUT });
}

/** The controls that read history: as-of browsing and restore. */
function historyControls(page: Page) {
  return [
    page.getByLabel("As of revision"),
    page.getByRole("button", { name: "View", exact: true }),
    page.getByRole("button", { name: "Restore...", exact: true }),
  ];
}

/** Writes one key straight into a database's store. */
async function seedKey(page: Page, database: string, key: string): Promise<void> {
  await page.evaluate(
    async ([db, k]) => {
      const w = window as unknown as {
        go: { main: { KVBinding: { Put: (database: string, key: string, value: string) => Promise<void> } } };
      };
      await w.go.main.KVBinding.Put(db!, k!, "v1");
    },
    [database, key],
  );
}

/** Puts the restore sheet's address on the open page and lets it be drawn. */
async function gotoRestoreAddress(page: Page): Promise<void> {
  await page.evaluate(async () => {
    window.location.hash = `${window.location.hash.split("?")[0]}?sheet=kv-restore`;
    await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
  });
}

test.describe("KV Explorer revision status", () => {
  test.use({
    mockState: {
      ...secondLaunchEmbeddedState,
      databases: [
        { name: "kv-plain", backend: "memory", status: "open" },
        { name: "kv-mvcc", backend: "pebble", status: "open" },
        { name: "kv-other", backend: "pebble", status: "open" },
      ],
      noRevisionDatabases: ["kv-plain"],
    },
  });

  test("a store without revisions disables as-of browsing and restore", async ({ page }) => {
    await page.goto("/");
    await openDatabase(page, "kv-plain");
    await expect(page.getByTestId("kv-revisions-unavailable")).toBeVisible({ timeout: LOAD_TIMEOUT });
    for (const control of historyControls(page)) {
      await expect(control).toBeDisabled();
      await expect(control).toHaveAttribute("title", NO_HISTORY);
    }
    // It is no fault: the line keeps its dash.
    await expect(page.getByTestId("kv-current-revision")).toHaveText(/^\s*Current revision:\s*—\s*$/);

    await openDatabase(page, "kv-mvcc");
    await expect(page.getByTestId("kv-current-revision")).toHaveText(/Current revision:\s*0/);
    for (const control of historyControls(page)) {
      await expect(control).toBeEnabled();
      await expect(control).not.toHaveAttribute("title");
    }
  });

  test("an entry of a store without revisions offers no lookup and no restore", async ({ page }) => {
    await page.goto("/");
    await seedKey(page, "kv-plain", "alpha");
    await openDatabase(page, "kv-plain");
    await expect(page.getByTestId("kv-revisions-unavailable")).toBeVisible({ timeout: LOAD_TIMEOUT });
    const row = page.getByTestId("kv-table").getByText("alpha", { exact: true });
    await row.click();
    const sheet = page.getByTestId("kv-entry-sheet");
    await expect(sheet.getByLabel("Value at revision")).toBeDisabled();
    const lookUp = sheet.getByRole("button", { name: "Look up" });
    await expect(lookUp).toBeDisabled();
    await expect(lookUp).toHaveAttribute("title", NO_HISTORY);
    await page.keyboard.press("Escape");

    // A revision being viewed stays across the switch, and its entries offer
    // "Restore this key".
    await openDatabase(page, "kv-mvcc");
    await page.getByLabel("As of revision").fill("1");
    await page.getByRole("button", { name: "View", exact: true }).click();
    await expect(page.getByText("Viewing historical state as of revision")).toBeVisible();
    await openDatabase(page, "kv-plain");
    await expect(page.getByTestId("kv-revisions-unavailable")).toBeVisible();
    await row.click();
    const restore = sheet.getByRole("button", { name: "Restore this key" });
    await expect(restore).toBeDisabled();
    await expect(restore).toHaveAttribute("title", NO_HISTORY);
  });

  test("the restore address opens nothing on a store without revisions", async ({ page }) => {
    await page.goto("/");
    const sheet = page.getByTestId("kv-restore-sheet");
    await openDatabase(page, "kv-mvcc");
    await expect(page.getByTestId("kv-current-revision")).toHaveText(/Current revision:\s*0/, { timeout: LOAD_TIMEOUT });
    await gotoRestoreAddress(page);
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await openDatabase(page, "kv-plain");
    await expect(page.getByTestId("kv-revisions-unavailable")).toBeVisible();
    await gotoRestoreAddress(page);
    await expect(sheet).toBeHidden();
    // The address is dropped, so the next database does not open the sheet.
    await expect(page).not.toHaveURL(/sheet=/);
  });

  test("Back to live works on a store without revisions", async ({ page }) => {
    await page.goto("/");
    await openDatabase(page, "kv-mvcc");
    await expect(page.getByTestId("kv-current-revision")).toHaveText(/Current revision:\s*0/, { timeout: LOAD_TIMEOUT });
    await page.getByLabel("As of revision").fill("1");
    await page.getByRole("button", { name: "View", exact: true }).click();
    await expect(page.getByText("Viewing historical state as of revision")).toBeVisible();

    // The revision being viewed stays across the switch.
    await openDatabase(page, "kv-plain");
    await expect(page.getByTestId("kv-revisions-unavailable")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await page.getByRole("button", { name: "Back to live" }).click();
    await expect(page.getByText("Viewing historical state as of revision")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "View", exact: true })).toBeDisabled();
  });

  test("a revision that could not be read shows the fault until it is gone", async ({ page }) => {
    await page.goto("/");
    await injectError(page, CURRENT_REVISION, "permission denied");
    await openDatabase(page, "kv-mvcc");

    const line = page.getByTestId("kv-current-revision");
    await expect(line).toHaveText(/Current revision:\s*could not be read.*permission denied/, { timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("kv-revisions-unavailable")).toHaveCount(0);
    for (const control of historyControls(page)) await expect(control).toBeEnabled();

    await clearError(page, CURRENT_REVISION);
    await page.getByRole("button", { name: "Refresh" }).first().click();
    await expect(line).toHaveText(/^\s*Current revision:\s*0\s*$/);
  });

  for (const message of [
    // No status, and a number that is no status.
    "failed to read revision 501",
    // A stated status decides, whatever the rest of the text says.
    "transport: request GET /kv/revision failed (status 500): value codec not implemented",
  ]) {
    test(`"${message}" is a fault, not a store without revisions`, async ({ page }) => {
      await page.goto("/");
      await injectError(page, CURRENT_REVISION, message);
      await openDatabase(page, "kv-mvcc");
      const line = page.getByTestId("kv-current-revision");
      await expect(line).toContainText(message, { timeout: LOAD_TIMEOUT });
      await expect(page.getByTestId("kv-revisions-unavailable")).toHaveCount(0);
      for (const control of historyControls(page)) await expect(control).toBeEnabled();
    });
  }

  test("a fault that says something else is not implemented keeps the history on", async ({ page }) => {
    const message = "failed to read revision: value codec not implemented";
    await page.goto("/");
    await injectError(page, CURRENT_REVISION, message);
    await openDatabase(page, "kv-mvcc");
    const line = page.getByTestId("kv-current-revision");
    await expect(line).toContainText(message, { timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("kv-revisions-unavailable")).toHaveCount(0);
    for (const control of historyControls(page)) await expect(control).toBeEnabled();

    // The fault is not remembered as an answer: the next refresh asks again.
    await clearError(page, CURRENT_REVISION);
    await page.getByRole("button", { name: "Refresh" }).first().click();
    await expect(line).toHaveText(/^\s*Current revision:\s*0\s*$/);
  });

  for (const message of [
    "not implemented",
    "transport: method not implemented: mvcc.currentRevision",
    "rpc error: code = Unimplemented desc = the store keeps no revisions",
  ]) {
    test(`"${message}" is a store without revisions`, async ({ page }) => {
      await page.goto("/");
      await injectError(page, CURRENT_REVISION, message);
      await openDatabase(page, "kv-mvcc");
      await expect(page.getByTestId("kv-revisions-unavailable")).toBeVisible({ timeout: LOAD_TIMEOUT });
      for (const control of historyControls(page)) await expect(control).toBeDisabled();
    });
  }

  test("a fault of one database is not shown for the next", async ({ page }) => {
    await page.goto("/");
    await injectError(page, CURRENT_REVISION, "permission denied");
    await openDatabase(page, "kv-mvcc");
    const line = page.getByTestId("kv-current-revision");
    await expect(line).toHaveText(/could not be read/, { timeout: LOAD_TIMEOUT });

    await openDatabase(page, "kv-plain");
    await expect(page.getByTestId("kv-revisions-unavailable")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(line).toHaveText(/^\s*Current revision:\s*—\s*$/);

    // Coming back to a store known to keep no revisions asks nothing, and
    // must drop the other database's fault all the same.
    await openDatabase(page, "kv-mvcc");
    await expect(line).toHaveText(/could not be read/);
    await openDatabase(page, "kv-plain");
    await expect(line).toHaveText(/^\s*Current revision:\s*—\s*$/);
  });

  test("a revision does not outlive a switch to a store without revisions", async ({ page }) => {
    const listing = "KVBinding.List@kv-plain";
    await page.goto("/");
    // The first visit records that kv-plain keeps no revisions.
    await openDatabase(page, "kv-plain");
    await expect(page.getByTestId("kv-revisions-unavailable")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await openDatabase(page, "kv-mvcc");
    const line = page.getByTestId("kv-current-revision");
    await expect(line).toHaveText(/^\s*Current revision:\s*0\s*$/);
    await page.getByLabel("Keys only").click();

    // The listing comes before the revision read: held, it keeps the page as
    // the switch left it.
    await holdCall(page, listing);
    await openDatabase(page, "kv-plain");
    await expect.poll(() => heldCallCount(page, listing)).toBeGreaterThan(0);
    await expect(page.getByTestId("kv-revisions-unavailable")).toBeVisible();
    expect(await line.textContent()).toMatch(/^\s*Current revision:\s*—\s*$/);
    await releaseCall(page, listing);
  });

  test("a revision neither shows nor bounds a compaction while the next database's is read", async ({ page }) => {
    await page.goto("/");
    await openDatabase(page, "kv-mvcc");
    const line = page.getByTestId("kv-current-revision");
    await expect(line).toHaveText(/^\s*Current revision:\s*0\s*$/, { timeout: LOAD_TIMEOUT });

    await holdCall(page, CURRENT_REVISION);
    await openDatabase(page, "kv-other");
    await expect.poll(() => heldCallCount(page, CURRENT_REVISION)).toBeGreaterThan(0);
    expect(await line.textContent()).toMatch(/^\s*Current revision:\s*—\s*$/);
    await page.getByLabel("Compact revision").fill("5");
    await page.getByRole("button", { name: "Compact to revision" }).click();
    await expect(page.getByTestId("kv-compact-confirm")).toBeVisible();

    await releaseCall(page, CURRENT_REVISION);
    await expect(line).toHaveText(/^\s*Current revision:\s*0\s*$/);
  });
});

webTest.describe("KV Explorer revision status over REST", () => {
  webTest.use({
    webMockState: {
      sealStatus: {
        sealed: false,
        initialized: true,
        strategy: "passphrase",
        hardware_backed: false,
        initialized_at: "2026-01-01T00:00:00Z",
      },
      databases: [{ name: "ledger", backend: "pebble", status: "open" }],
    },
  });

  webTest("a 500 whose message holds 501 is a fault, and the next read is still made", async ({ page }) => {
    let healthy = false;
    let reads = 0;
    await page.route(/\/kv(\/|\?|$)/, (route) => {
      void route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kvs: [], count: 0 }) });
    });
    await page.route(/\/kv\/revision(\?|$)/, (route) => {
      reads += 1;
      void route.fulfill({
        status: healthy ? 200 : 500,
        contentType: "application/json",
        body: JSON.stringify(healthy ? { revision: 502 } : { error: "failed to read revision 501" }),
      });
    });
    await page.goto("/");
    await openDatabase(page, "ledger");

    const line = page.getByTestId("kv-current-revision");
    await expect(line).toHaveText(/could not be read.*failed to read revision 501/, { timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("kv-revisions-unavailable")).toHaveCount(0);
    for (const control of historyControls(page)) await expect(control).toBeEnabled();

    healthy = true;
    const before = reads;
    await page.getByRole("button", { name: "Refresh" }).first().click();
    await expect(line).toHaveText(/^\s*Current revision:\s*502\s*$/);
    expect(reads).toBeGreaterThan(before);
  });
});
