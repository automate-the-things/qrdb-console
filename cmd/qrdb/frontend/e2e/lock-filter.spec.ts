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

// The lock list's prefix filter: a prefix is sent when it is applied, not
// while it is typed, and the rows are those of the prefix applied last.

import type { Page } from "@playwright/test";
import { defaultWebMockState, webTest as test, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;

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

interface ListMock {
  /** The prefix of each list request in order, "" for none. */
  prefixes: string[];
  /** Holds the replies for prefix until release is called for it. */
  hold(prefix: string): void;
  release(prefix: string): void;
}

/** Answers each list request with one lock, named after the request's prefix. */
async function mockLockList(page: Page): Promise<ListMock> {
  const prefixes: string[] = [];
  const holds = new Map<string, { opened: Promise<void>; open: () => void }>();
  await page.route("**/kv/scan**", (route) => route.fulfill({ json: { kvs: [], more: false } }));
  await page.route("**/kv/revision**", (route) => route.fulfill({ json: { revision: 1 } }));
  await page.route(/\/lock\/list/, async (route) => {
    const prefix = new URL(route.request().url()).searchParams.get("prefix") ?? "";
    prefixes.push(prefix);
    await holds.get(prefix)?.opened;
    await route.fulfill({ json: { locks: [lock(`${prefix}row`)] } });
  });
  return {
    prefixes,
    hold: (prefix) => {
      let open = (): void => {};
      const opened = new Promise<void>((resolve) => (open = resolve));
      holds.set(prefix, { opened, open });
    },
    release: (prefix) => holds.get(prefix)?.open(),
  };
}

async function openLocks(page: Page): Promise<void> {
  await page.goto("/#/db/orders/locks");
  await expect(page.getByTestId("lock-table").getByText("row", { exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
}

test.describe("Lock prefix filter", () => {
  test.use({
    webMockState: {
      ...defaultWebMockState,
      databases: [{ name: "orders", backend: "pebble", status: "open" }],
    },
  });

  test("a typed prefix is sent only by Filter", async ({ page }) => {
    const list = await mockLockList(page);
    await openLocks(page);
    expect(list.prefixes).toEqual([""]);

    await page.getByPlaceholder("e.g. jobs/").pressSequentially("jobs/");
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await expect(page.getByTestId("lock-table").getByText("jobs/row")).toBeVisible();
    expect(list.prefixes).toEqual(["", "jobs/"]);
  });

  test("auto-refresh keeps the applied prefix while another is typed", async ({ page }) => {
    const list = await mockLockList(page);
    await openLocks(page);
    await page.getByPlaceholder("e.g. jobs/").pressSequentially("jobs/");
    await page.getByRole("switch", { name: "Auto-refresh" }).click();

    // The first read, the one switching on makes, and one of the timer.
    await expect.poll(() => list.prefixes.length, { timeout: LOAD_TIMEOUT }).toBeGreaterThanOrEqual(3);
    expect(new Set(list.prefixes)).toEqual(new Set([""]));
  });

  test("a late reply for an earlier prefix does not replace the rows", async ({ page }) => {
    const list = await mockLockList(page);
    list.hold("j");
    list.hold("jobs/");
    await openLocks(page);

    const field = page.getByPlaceholder("e.g. jobs/");
    await field.fill("j");
    await field.press("Enter");
    await expect.poll(() => list.prefixes).toContain("j");
    await field.fill("jobs/");
    await field.press("Enter");
    await expect.poll(() => list.prefixes).toContain("jobs/");

    const table = page.getByTestId("lock-table");
    list.release("jobs/");
    await expect(table.getByText("jobs/row")).toBeVisible();

    const late = page.waitForResponse((resp) => resp.url().endsWith("/lock/list?prefix=j"));
    list.release("j");
    await (await late).finished();
    // Lets the page act on the late reply before the rows are read.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 250)));
    await expect(table.getByText("jobs/row")).toBeVisible();
    await expect(table.getByText("jrow")).toHaveCount(0);
  });
});
