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

// The Vectors page of one database keeps nothing of another: a namespace
// selected in the database that was left is not selected in the next one, so
// Delete namespace cannot reach a namespace of the same name there.

import type { Page } from "@playwright/test";
import { defaultWebMockState, webTest as test, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;
const NAMESPACE = "docs";

/**
 * Both databases hold the namespace, with the vectors of the given IDs;
 * returns the databases asked for one.
 */
async function stubVectors(page: Page, vectorIds: readonly number[] = []): Promise<string[]> {
  const listed: string[] = [];
  // The workspace opens on the Data tab, which lists keys.
  await page.route("**/kv/scan**", (route) => route.fulfill({ json: { kvs: [], more: false } }));
  await page.route("**/kv/revision**", (route) => route.fulfill({ json: { revision: 1 } }));
  await page.route("**/vector/namespaces**", (route) => {
    listed.push(route.request().headers()["x-qrdb-database"] ?? "");
    return route.fulfill({ json: { namespaces: [NAMESPACE] } });
  });
  await page.route("**/vector/namespace/info**", (route) =>
    route.fulfill({
      json: { namespace: NAMESPACE, dimension: 3, distance_metric: "cosine", index_type: "hnsw", vector_count: vectorIds.length },
    }),
  );
  await page.route("**/vector/list**", (route) =>
    route.fulfill({ json: { vectors: vectorIds.map((id) => ({ id })), total_count: vectorIds.length } }),
  );
  return listed;
}

async function openVectors(page: Page, database: string): Promise<void> {
  await page.locator("aside").getByText(database, { exact: true }).click();
  await expect(page.locator(".breadcrumbs").getByText(database)).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.getByRole("tab", { name: "Vectors", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Vector store" })).toBeVisible({ timeout: LOAD_TIMEOUT });
}

test.describe("Vectors across databases", () => {
  test.use({
    webMockState: {
      ...defaultWebMockState,
      databases: [
        { name: "orders", backend: "pebble", status: "open" },
        { name: "billing", backend: "pebble", status: "open" },
      ],
    },
  });

  test("a jump through history to another database selects no namespace there", async ({ page }) => {
    const listed = await stubVectors(page);
    await page.goto("/");
    await openVectors(page, "orders");
    const ordersUrl = page.url();
    await openVectors(page, "billing");
    const select = page.getByTestId("vector-namespace-select");
    await select.selectOption(NAMESPACE);
    const deleteButton = page.getByRole("button", { name: "Delete namespace", exact: true });
    await expect(deleteButton).toBeVisible();

    // Over the Data tab of billing, straight to the Vectors tab of orders.
    listed.length = 0;
    await page.evaluate(() => window.history.go(-2));
    await expect(page).toHaveURL(ordersUrl);
    await expect.poll(() => listed).toContain("orders");
    await expect(page.getByRole("tab", { name: "Vectors", exact: true })).toHaveAttribute("aria-selected", "true");

    await expect(select).toHaveValue("");
    await expect(deleteButton).toHaveCount(0);
  });

  test("a vector ticked in one database is not ticked in the next, where its ID exists too", async ({ page }) => {
    const listed = await stubVectors(page, [7]);
    await page.goto("/");
    await openVectors(page, "orders");
    const ordersUrl = page.url();
    await openVectors(page, "billing");
    const select = page.getByTestId("vector-namespace-select");
    const row = page.getByRole("checkbox", { name: "Select 7", exact: true });
    const selection = page.getByTestId("vector-selection");
    await select.selectOption(NAMESPACE);
    await row.check();
    await expect(selection).toContainText("1 selected");

    listed.length = 0;
    await page.evaluate(() => window.history.go(-2));
    await expect(page).toHaveURL(ordersUrl);
    await expect.poll(() => listed).toContain("orders");
    await select.selectOption(NAMESPACE);
    await expect(row).toBeVisible();
    await expect(row).not.toBeChecked();
    await expect(selection).not.toContainText("selected");
  });
});
