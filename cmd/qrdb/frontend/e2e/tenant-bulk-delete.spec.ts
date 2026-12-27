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
 * Delete Selected on the Tenants page deletes the tenants that were ticked,
 * whatever the sort, filter or page. A deleted tenant's id is retired for good,
 * so every deleting test asserts the exact ids sent to the server.
 */

import { test, expect, secondLaunchEmbeddedState } from "./fixtures/wails-mock.ts";
import type { MockState, MockTenantInfo } from "./fixtures/wails-mock.ts";
import type { Locator, Page } from "@playwright/test";

/** Timeout for async operations and view transitions. */
const LOAD_TIMEOUT = 10_000;

/** More than one page of 10, and enough for a range that ends on row 15. */
const TENANT_COUNT = 16;

/** The id of the nth tenant (from 1) in the order the server lists them. */
function tenantId(n: number): string {
  return `acme-${String(n).padStart(2, "0")}`;
}

/** The ids of tenants `first` to `last`, counting down when `first` is larger. */
function tenantIds(first: number, last: number): string[] {
  const step = first <= last ? 1 : -1;
  return Array.from({ length: Math.abs(last - first) + 1 }, (_, i) => tenantId(first + i * step));
}

function bulkState(): MockState {
  return {
    ...secondLaunchEmbeddedState,
    tenants: tenantIds(1, TENANT_COUNT).map((id, i) => ({
      id,
      name: `Tenant ${String(i + 1).padStart(2, "0")}`,
      quotas: null,
      status: "active",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    })),
  };
}

interface TenantBindingWindow {
  go: {
    main: {
      TenantBinding: {
        Delete: (id: string) => Promise<unknown>;
      };
    };
  };
  __deletedIds: string[];
  __releaseDelete: () => void;
}

/** Opens the tenant list and records every id sent to TenantBinding.Delete. */
async function openTenants(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.locator("aside").getByText("Tenants").click();
  await expect(rows(page)).toHaveCount(10, { timeout: LOAD_TIMEOUT });
  await page.evaluate(() => {
    const w = window as unknown as TenantBindingWindow;
    const binding = w.go.main.TenantBinding;
    const original = binding.Delete;
    w.__deletedIds = [];
    binding.Delete = async (id) => {
      w.__deletedIds.push(id);
      return original(id);
    };
  });
}

function table(page: Page): Locator {
  return page.getByRole("grid", { name: "Data table" });
}

function rows(page: Page): Locator {
  return table(page).locator("tbody tr[data-index]");
}

/** The checkbox of the nth row on the page, from 1. */
function rowCheckbox(page: Page, n: number): Locator {
  return table(page).getByRole("checkbox", { name: `Select row ${n}`, exact: true });
}

function tickedRows(page: Page): Locator {
  return table(page).locator('tbody input[type="checkbox"]:checked');
}

function deleteSelected(page: Page): Locator {
  return page.getByRole("button", { name: "Delete Selected" });
}

function confirmDialog(page: Page): Locator {
  return page.getByRole("dialog").filter({ hasText: "Confirm Delete" });
}

async function sortById(page: Page, direction: "ascending" | "descending"): Promise<void> {
  const header = table(page).locator('th[data-column-id="id"]');
  await header.click();
  if (direction === "descending") await header.click();
  await expect(header).toHaveAttribute("aria-sort", direction);
}

async function filterByName(page: Page, text: string): Promise<void> {
  await table(page).locator('th[data-column-id="name"]').getByTitle("Filter this column").click();
  const popup = page.getByRole("dialog", { name: "Filter Name" });
  await popup.getByPlaceholder("Enter filter value...").fill(text);
  await popup.getByRole("button", { name: "Apply" }).click();
  await expect(popup).toHaveCount(0);
}

/** Runs Delete Selected; the ids sent are checked before the dialog's wording. */
async function deleteAndExpect(page: Page, ids: string[]): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as TenantBindingWindow).__deletedIds = [];
  });
  await deleteSelected(page).click();
  const message = await confirmDialog(page).textContent();
  await confirmDialog(page).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText(/^Deleted \d+ tenants?\.$/).last()).toBeVisible({ timeout: LOAD_TIMEOUT });
  const sent = await page.evaluate(() => (window as unknown as TenantBindingWindow).__deletedIds);
  expect(sent, "ids sent to the server").toEqual(ids);
  expect(message, "ids named in the dialog").toContain(`: ${ids.join(", ")}?`);
}

async function expectNothingSelected(page: Page): Promise<void> {
  await expect(tickedRows(page)).toHaveCount(0);
  await expect(deleteSelected(page)).toBeDisabled();
}

test.describe("Admin - Tenant bulk delete", () => {
  test.use({ mockState: bulkState() });

  test("deletes the ticked tenant in a sorted list", async ({ page }) => {
    await openTenants(page);
    await sortById(page, "descending");
    await rowCheckbox(page, 1).check();
    await deleteAndExpect(page, [tenantId(16)]);
  });

  test("deletes the ticked tenant in a filtered list", async ({ page }) => {
    await openTenants(page);
    await filterByName(page, "Tenant 05");
    await expect(rows(page)).toHaveCount(1);
    await rowCheckbox(page, 1).check();
    await deleteAndExpect(page, [tenantId(5)]);
  });

  test("a sort clears the ticks", async ({ page }) => {
    await openTenants(page);
    await rowCheckbox(page, 2).check();
    await sortById(page, "descending");
    await expectNothingSelected(page);
    await rowCheckbox(page, 2).check();
    await deleteAndExpect(page, [tenantId(15)]);
  });

  test("a filter clears the ticks", async ({ page }) => {
    await openTenants(page);
    await rowCheckbox(page, 1).check();
    await filterByName(page, "Tenant 05");
    await expect(rows(page)).toHaveCount(1);
    await expectNothingSelected(page);
    await rowCheckbox(page, 1).check();
    await deleteAndExpect(page, [tenantId(5)]);
  });

  test("clearing a filter clears the ticks", async ({ page }) => {
    await openTenants(page);
    await filterByName(page, "Tenant 05");
    await rowCheckbox(page, 1).check();
    await table(page).locator('th[data-column-id="name"]').getByTitle("Filter this column").click();
    await page.getByRole("dialog", { name: "Filter Name" }).getByRole("button", { name: "Clear" }).click();
    await expect(rows(page)).toHaveCount(10);
    await expectNothingSelected(page);
  });

  test("deletes the ticked tenant on page 2 of a sorted list", async ({ page }) => {
    await openTenants(page);
    await sortById(page, "descending");
    await table(page).getByTitle("Next page").click();
    await expect(rows(page)).toHaveCount(6);
    await rowCheckbox(page, 2).check();
    await deleteAndExpect(page, [tenantId(5)]);
  });

  test("ticks on two pages are deleted together", async ({ page }) => {
    await openTenants(page);
    await sortById(page, "descending");
    await rowCheckbox(page, 1).check();
    await table(page).getByTitle("Next page").click();
    await expect(rows(page)).toHaveCount(6);
    await rowCheckbox(page, 2).check();
    await deleteAndExpect(page, [tenantId(16), tenantId(5)]);
  });

  test("the sort survives a delete and the next delete is right too", async ({ page }) => {
    await openTenants(page);
    await sortById(page, "descending");
    await rowCheckbox(page, 1).check();
    await deleteAndExpect(page, [tenantId(16)]);
    await expect(rows(page).first()).toContainText(tenantId(15));
    await expectNothingSelected(page);
    await rowCheckbox(page, 1).check();
    await deleteAndExpect(page, [tenantId(15)]);
  });

  test("select all deletes the tenants on the page", async ({ page }) => {
    await openTenants(page);
    await sortById(page, "descending");
    await table(page).getByRole("checkbox", { name: "Select all rows" }).check();
    await deleteAndExpect(page, tenantIds(16, 7));
  });

  test("Ctrl+A selects the tenants on the page and Escape clears them", async ({ page }) => {
    await openTenants(page);
    await sortById(page, "descending");
    await table(page).focus();
    await page.keyboard.press("Control+a");
    await expect(tickedRows(page)).toHaveCount(10);
    await page.keyboard.press("Escape");
    await expectNothingSelected(page);
    await page.keyboard.press("Control+a");
    await deleteAndExpect(page, tenantIds(16, 7));
  });

  test("shift-click ticks the range from the last ticked row, across pages", async ({ page }) => {
    await openTenants(page);
    await rowCheckbox(page, 3).click();
    await table(page).getByTitle("Next page").click();
    await expect(rows(page)).toHaveCount(6);
    await rowCheckbox(page, 5).click({ modifiers: ["Shift"] });
    await expect(tickedRows(page)).toHaveCount(5);
    await expect(rowCheckbox(page, 6)).not.toBeChecked();
    await deleteAndExpect(page, tenantIds(3, 15));
  });

  test("a sort forgets where a shift-click range starts", async ({ page }) => {
    await openTenants(page);
    await rowCheckbox(page, 3).click();
    await sortById(page, "descending");
    await rowCheckbox(page, 5).click({ modifiers: ["Shift"] });
    await deleteAndExpect(page, [tenantId(12)]);
  });

  test("shift-click on a ticked row unticks it", async ({ page }) => {
    await openTenants(page);
    await rowCheckbox(page, 1).click();
    await rowCheckbox(page, 3).click({ modifiers: ["Shift"] });
    await expect(tickedRows(page)).toHaveCount(3);
    await rowCheckbox(page, 2).click({ modifiers: ["Shift"] });
    await expect(rowCheckbox(page, 2)).not.toBeChecked();
    await expect(tickedRows(page)).toHaveCount(2);
    // The next range must not bring the unticked row back.
    await rowCheckbox(page, 5).click({ modifiers: ["Shift"] });
    await deleteAndExpect(page, [tenantId(1), tenantId(3), tenantId(5)]);
  });

  test("a range does not start from a row that was unticked", async ({ page }) => {
    await openTenants(page);
    await rowCheckbox(page, 1).click();
    await rowCheckbox(page, 3).click();
    await rowCheckbox(page, 3).click();
    await rowCheckbox(page, 5).click({ modifiers: ["Shift"] });
    await expect(rowCheckbox(page, 3)).not.toBeChecked();
    await deleteAndExpect(page, [tenantId(1), tenantId(5)]);
  });

  test("a refresh of the list clears the ticks and disables Delete Selected", async ({ page }) => {
    await openTenants(page);
    await rowCheckbox(page, 3).check();
    await expect(deleteSelected(page)).toBeEnabled();
    await page.getByTestId(`tenant-status-suspended-${tenantId(5)}`).click();
    await page.getByTestId("tenant-lifecycle-confirm-confirm").click();
    await expect(page.getByTestId(`tenant-status-${tenantId(5)}`)).toContainText("Suspended", { timeout: LOAD_TIMEOUT });
    await expect(rows(page)).toHaveCount(10);
    await expectNothingSelected(page);
  });

  test("a refresh while the dialog is open does not change what is deleted", async ({ page }) => {
    await openTenants(page);
    // Hold the first delete back, so that its list refresh lands under the second dialog.
    await page.evaluate(() => {
      const w = window as unknown as TenantBindingWindow;
      const binding = w.go.main.TenantBinding;
      const original = binding.Delete;
      const gate = new Promise<void>((resolve) => (w.__releaseDelete = resolve));
      binding.Delete = async (id) => {
        await gate;
        return original(id);
      };
    });
    await sortById(page, "descending");
    await rowCheckbox(page, 1).check();
    await deleteSelected(page).click();
    await confirmDialog(page).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(confirmDialog(page)).toHaveCount(0);
    await rowCheckbox(page, 1).uncheck();
    await rowCheckbox(page, 2).check();
    await deleteSelected(page).click();
    await expect(confirmDialog(page)).toBeVisible();

    await page.evaluate(() => (window as unknown as TenantBindingWindow).__releaseDelete());
    await expect(rows(page).first()).toContainText(tenantId(15), { timeout: LOAD_TIMEOUT });

    const message = await confirmDialog(page).textContent();
    await confirmDialog(page).getByRole("button", { name: "Delete", exact: true }).click();
    await expect(rows(page).first()).toContainText(tenantId(14), { timeout: LOAD_TIMEOUT });
    const sent = await page.evaluate(() => (window as unknown as TenantBindingWindow).__deletedIds);
    expect(sent).toEqual([tenantId(16), tenantId(15)]);
    expect(message).toContain(`: ${tenantId(15)}?`);
  });
});

test.describe("Admin - Tenant list sort", () => {
  const [first, second, third, fourth] = bulkState().tenants as [
    MockTenantInfo,
    MockTenantInfo,
    MockTenantInfo,
    MockTenantInfo,
  ];
  // Two tenants without a creation time: the first sort key cannot order them.
  test.use({
    mockState: {
      ...bulkState(),
      tenants: [
        first,
        { ...second, created_at: undefined as unknown as string },
        { ...third, created_at: undefined as unknown as string },
        fourth,
      ],
    },
  });

  test("rows with no value in the first sort column follow the second", async ({ page }) => {
    await page.goto("/");
    await page.locator("aside").getByText("Tenants").click();
    await expect(rows(page)).toHaveCount(4, { timeout: LOAD_TIMEOUT });
    const ids = rows(page).locator("td:nth-child(2)");
    const idHeader = table(page).locator('th[data-column-id="id"]');

    await table(page).locator('th[data-column-id="createdAt"]').click();
    await idHeader.click({ modifiers: ["Shift"] });
    await expect(idHeader).toHaveAttribute("aria-sort", "ascending");
    await expect(ids).toHaveText([1, 4, 2, 3].map(tenantId));

    await idHeader.click({ modifiers: ["Shift"] });
    await expect(idHeader).toHaveAttribute("aria-sort", "descending");
    await expect(ids).toHaveText([4, 1, 3, 2].map(tenantId));
  });

  test("a sortable header shows the sort hint on hover", async ({ page }) => {
    await page.goto("/");
    await page.locator("aside").getByText("Tenants").click();
    await expect(rows(page)).toHaveCount(4, { timeout: LOAD_TIMEOUT });
    const header = table(page).locator('th[data-column-id="updatedAt"]');
    const hint = header.locator("span:has(> svg)");
    await expect(hint).toHaveCSS("opacity", "0");
    await header.hover();
    await expect(hint).toHaveCSS("opacity", "0.3");
  });
});
