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

/**
 * What the admin database page changes shows at once everywhere else: a
 * dropped database leaves the navigation and the workspace, and the SQL tab
 * follows the wire protocol switches.
 */

import {
  test,
  expect,
  secondLaunchEmbeddedState,
  injectError,
  type MockState,
} from "./fixtures/wails-mock.ts";
import type { Locator, Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;

const twoDatabases: MockState = {
  ...secondLaunchEmbeddedState,
  databases: [
    { name: "orders", backend: "pebble", status: "open" },
    { name: "stock", backend: "pebble", status: "open" },
  ],
};

async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

function railEntry(page: Page, name: string): Locator {
  return page.getByTestId("rail").getByTitle(name, { exact: true });
}

/** Opens a database's workspace from the rail and returns its address. */
async function openWorkspace(page: Page, name: string): Promise<string> {
  await railEntry(page, name).click();
  await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
  return new URL(page.url()).hash;
}

/** Opens a database's admin page through the Databases list. */
async function openDetail(page: Page, name: string): Promise<Locator> {
  await page.locator('aside button[title="Databases"]').click();
  const main = page.locator("main");
  await main.getByTestId("database-table").getByText(name, { exact: true }).click();
  await expect(main.getByTestId("database-info")).toBeVisible({ timeout: LOAD_TIMEOUT });
  return main;
}

/** Goes back to the list: an open detail page would reopen on the next visit. */
async function leaveDetail(page: Page): Promise<void> {
  await page.getByTestId("database-detail").getByRole("button", { name: "Databases" }).click();
  await expect(page).not.toHaveURL(/sheet=/);
}

async function drop(page: Page): Promise<void> {
  await page.getByTestId("database-drop").click();
  await page.getByTestId("database-drop-confirm-confirm").click();
}

/** Clicks a switch whose change the server refuses: it stays off and usable. */
async function refuseProtocolChange(page: Page, toggle: Locator): Promise<void> {
  const reason = `refused ${String(await toggle.getAttribute("data-testid"))}`;
  await injectError(page, "DatabaseBinding.UpdateProtocol", reason);
  await toggle.click();
  await expect(page.getByText(reason)).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
}

test.describe("Database state shared with the navigation and the workspace", () => {
  test.use({ mockState: twoDatabases });

  test("a dropped database leaves the rail and the workspace without a reload", async ({ page }) => {
    await openApp(page);
    const workspace = await openWorkspace(page, "orders");
    await openDetail(page, "orders");
    await drop(page);

    await expect(page.getByText('Database "orders" dropped')).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(railEntry(page, "orders")).toHaveCount(0);
    await expect(railEntry(page, "stock")).toBeVisible();

    await page.evaluate((hash) => {
      location.hash = hash;
    }, workspace);
    await expect(page.locator("main").getByText("Database Not Found")).toBeVisible({ timeout: LOAD_TIMEOUT });
  });

  test("a dropped database leaves the list when the list cannot be read again", async ({ page }) => {
    await openApp(page);
    await openDetail(page, "orders");
    await injectError(page, "DatabaseBinding.List", "list refused");
    await drop(page);

    await expect(page.getByTestId("database-list-error")).toBeVisible({ timeout: LOAD_TIMEOUT });
    const table = page.getByTestId("database-table");
    await expect(table.getByText("stock", { exact: true })).toBeVisible();
    await expect(table.getByText("orders", { exact: true })).toHaveCount(0);
  });

  test("a database whose drop is refused stays in the rail", async ({ page }) => {
    await openApp(page);
    await openDetail(page, "orders");
    await injectError(page, "DatabaseBinding.Drop", "drop refused");
    await drop(page);

    await expect(page.getByText("drop refused")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(railEntry(page, "orders")).toBeVisible();
  });

  test("the SQL tab follows the PostgreSQL switch without a reload", async ({ page }) => {
    await openApp(page);
    const sqlTab = page.getByRole("tab", { name: "SQL browser" });
    await openWorkspace(page, "orders");
    await expect(sqlTab).toHaveCount(0);

    await openDetail(page, "orders");
    await page.getByTestId("database-sql-postgresql").click();
    await expect(page.getByText("PostgreSQL enabled")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await leaveDetail(page);
    await openWorkspace(page, "orders");
    await expect(sqlTab).toBeVisible();

    await openDetail(page, "orders");
    await page.getByTestId("database-sql-postgresql").click();
    await expect(page.getByText("PostgreSQL disabled")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await openWorkspace(page, "orders");
    await expect(sqlTab).toHaveCount(0);
  });

  test("a refused protocol change leaves the database page's switch where it was", async ({ page }) => {
    await openApp(page);
    await openDetail(page, "orders");
    await refuseProtocolChange(page, page.getByTestId("database-sql-mysql"));
    await refuseProtocolChange(page, page.getByTestId("database-sql-postgresql"));
  });

  test("a refused protocol change leaves the workspace settings' switch where it was", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page, "orders");
    await page.getByRole("tab", { name: "Settings", exact: true }).click();
    await refuseProtocolChange(page, page.getByTestId("db-protocol-mysql"));
    await refuseProtocolChange(page, page.getByTestId("db-protocol-postgresql"));
  });
});
