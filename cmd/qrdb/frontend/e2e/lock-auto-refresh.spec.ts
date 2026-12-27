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

// Auto-refresh of the lock list on a server that answers more slowly than the
// refresh period: the answer is shown, and so is its error. A read the user
// causes still replaces one that is pending.

import type { Page, Route } from "@playwright/test";
import { defaultWebMockState, webTest as test, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;
const REFRESH_MS = 3_000;

function lock(key: string): Record<string, unknown> {
  return {
    key,
    fencing_token: 1,
    lease_id: 1,
    holder_id: "worker",
    reentrant: false,
    acquire_count: 1,
    ttl: 60,
    acquired_at: 1_767_225_600,
  };
}

/** Answers the first list read with "row-1" and holds every later one. */
async function mockLocks(page: Page): Promise<Route[]> {
  const reads: Route[] = [];
  await page.route("**/kv/scan**", (route) => route.fulfill({ json: { kvs: [], more: false } }));
  await page.route("**/kv/revision**", (route) => route.fulfill({ json: { revision: 1 } }));
  await page.route(/\/lock\/list/, async (route) => {
    reads.push(route);
    if (reads.length === 1) await answer(route, "row-1");
  });
  return reads;
}

function answer(route: Route | undefined, key: string): Promise<void> {
  if (route === undefined) throw new Error("the list read was not sent");
  return route.fulfill({ json: { locks: [lock(key)] } });
}

/** Switches auto-refresh on and lets one tick pass while its read is held. */
async function holdAcrossTick(page: Page): Promise<Route[]> {
  await page.clock.install();
  const reads = await mockLocks(page);
  await page.goto("/#/db/orders/locks");
  await expect(page.getByTestId("lock-table").getByText("row-1")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.getByRole("switch", { name: "Auto-refresh" }).click();
  await expect.poll(() => reads.length).toBe(2);
  await page.clock.runFor(REFRESH_MS);
  return reads;
}

test.describe("Lock auto-refresh on a slow server", () => {
  test.use({
    webMockState: {
      ...defaultWebMockState,
      databases: [{ name: "orders", backend: "pebble", status: "open" }],
    },
  });

  test("an answer that takes longer than the period updates the rows", async ({ page }) => {
    const reads = await holdAcrossTick(page);
    expect(reads).toHaveLength(2);
    await answer(reads[1], "row-2");
    const table = page.getByTestId("lock-table");
    await expect(table.getByText("row-2")).toBeVisible();

    // Refreshing goes on once the answer is in.
    await page.clock.runFor(REFRESH_MS);
    await expect.poll(() => reads.length).toBe(3);
    await answer(reads[2], "row-3");
    await expect(table.getByText("row-3")).toBeVisible();
  });

  test("a failure that takes longer than the period shows its error", async ({ page }) => {
    const reads = await holdAcrossTick(page);
    await reads[1]?.fulfill({ status: 500, json: { error: "lock store unavailable" } });
    await expect(page.getByText(/lock store unavailable/)).toBeVisible();
  });

  test("a filter replaces a pending refresh", async ({ page }) => {
    const reads = await holdAcrossTick(page);
    const before = reads.length;
    const field = page.getByPlaceholder("e.g. jobs/");
    await field.fill("jobs/");
    await field.press("Enter");
    await expect.poll(() => reads.length).toBe(before + 1);
    await answer(reads[before], "jobs/1");
    const table = page.getByTestId("lock-table");
    await expect(table.getByText("jobs/1")).toBeVisible();

    const late = page.waitForResponse((resp) => resp.url().endsWith("/lock/list"));
    await answer(reads[1], "row-2");
    await (await late).finished();
    // Lets the page act on the late answer before the rows are read.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    await expect(table.getByText("jobs/1")).toBeVisible();
    await expect(table.getByText("row-2")).toHaveCount(0);
  });

  test("a release replaces a pending refresh", async ({ page }) => {
    await page.route(/\/lock\/status\?/, (route) => route.fulfill({ json: lock("row-1") }));
    await page.route(/\/lock\/release/, (route) => route.fulfill({ json: { success: true } }));
    const reads = await holdAcrossTick(page);
    const before = reads.length;
    const table = page.getByTestId("lock-table");
    await table.getByText("row-1").click();
    await page.getByTestId("lock-sheet").getByRole("button", { name: "Release" }).click();
    await expect.poll(() => reads.length).toBe(before + 1);
    await answer(reads[before], "row-after");
    await expect(table.getByText("row-after")).toBeVisible();
  });
});
