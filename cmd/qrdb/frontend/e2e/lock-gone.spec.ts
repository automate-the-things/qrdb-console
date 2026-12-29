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

// The lock sheet for a lock nobody holds any more: the server answers its
// status with 404, which the SDK reads as null, and the sheet says so instead
// of loading for ever.

import type { Page } from "@playwright/test";
import { defaultWebMockState, webTest as test, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;

const heldLock = {
  key: "jobs/1",
  fencing_token: 42,
  lease_id: 9,
  holder_id: "worker-1",
  reentrant: false,
  acquire_count: 1,
  ttl: 60,
  acquired_at: 1_767_225_600,
};

/** Answers the lock status with status and body, and counts the list reads. */
async function mockLocks(page: Page, status: number, body: unknown): Promise<{ lists: number }> {
  const seen = { lists: 0 };
  await page.route("**/kv/scan**", (route) => route.fulfill({ json: { kvs: [], more: false } }));
  await page.route("**/kv/revision**", (route) => route.fulfill({ json: { revision: 1 } }));
  await page.route(/\/lock\/status\?/, (route) => route.fulfill({ status, json: body }));
  await page.route(/\/lock\/list/, (route) => {
    seen.lists++;
    return route.fulfill({ json: { locks: [] } });
  });
  return seen;
}

const DEEP_LINK = `/#/db/orders/locks?sheet=${encodeURIComponent("lock-jobs/1")}`;

test.describe("Lock sheet", () => {
  test.use({
    webMockState: {
      ...defaultWebMockState,
      databases: [{ name: "orders", backend: "pebble", status: "open" }],
    },
  });

  test("a lock that is gone says so and offers no action", async ({ page }) => {
    const seen = await mockLocks(page, 404, { error: "lock not found" });
    await page.goto(DEEP_LINK);

    const sheet = page.getByTestId("lock-sheet");
    await expect(sheet.getByRole("heading", { name: "Lock jobs/1" })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(sheet.getByText("This lock is no longer held.")).toBeVisible();
    await expect(sheet.getByText("Reading the lock…")).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Extend" })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Release" })).toHaveCount(0);
    // The list behind the sheet is read again: it may still show the lock.
    await expect.poll(() => seen.lists).toBe(2);
  });

  test("a held lock shows its details", async ({ page }) => {
    await mockLocks(page, 200, heldLock);
    await page.goto(DEEP_LINK);

    const sheet = page.getByTestId("lock-sheet");
    await expect(sheet.getByText("worker-1")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(sheet.getByText("42", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Extend" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Release" })).toBeVisible();
    await expect(sheet.getByText("This lock is no longer held.")).toHaveCount(0);
  });

  test("a status that cannot be read shows the error and closes the sheet", async ({ page }) => {
    await mockLocks(page, 500, { error: "lock store unavailable" });
    await page.goto(DEEP_LINK);

    await expect(page.getByText(/lock store unavailable/)).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("lock-sheet")).toBeHidden();
  });
});
