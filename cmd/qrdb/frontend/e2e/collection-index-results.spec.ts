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

// An index covers every key of its database, so the server's answer to a Query
// or a Scan can name documents of other collections and plain keys. A
// collection's Indexes tab lists only the documents of that collection.

import type { Locator, Page, Route } from "@playwright/test";
import { webTest as test, expect, defaultWebMockState } from "./fixtures/web-mode-mock.ts";

const INDEX = "shop.orders.status";

/** Keys of the database "shop" that are no document of its collection "orders". */
const FOREIGN = [
  "__col:shop:customers#1/cust-1",
  "__col:shop:orders2#1/longer-name",
  "__col:shop:orders2/longer-name-too",
  "__col:other:orders#1/other-database",
  "__col:shop:orders",
  "__col:shop:orders#notes",
  "__col:shop:orders#1",
  "__col:shop:orders#1/",
  "__col:shop:orders#/no-version",
  "__col:shop:orders#notes/no-number",
  "__col:shop:orders/",
  "config/plain-key",
  "plain",
];

/** The server's scan answer: the keys of each value. */
type ScanEntries = Record<string, string[]>;

function json(route: Route, body: unknown): Promise<void> {
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

/** Serves the collection "orders" with one index, which answers with the given keys and entries. */
async function openIndexes(page: Page, answer: { keys?: string[]; entries?: ScanEntries }): Promise<Locator> {
  const info = {
    name: "orders",
    database: "shop",
    id_strategy: "unix_nano",
    document_count: 0,
    created_at: "2026-01-01T00:00:00Z",
  };
  await page.route("**/v1/collections/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/collections/list")) return json(route, { collections: [info] });
    if (path.endsWith("/documents")) return json(route, { documents: [], total_count: 0 });
    return json(route, info);
  });
  await page.route("**/index/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/index/list")) return json(route, { names: [INDEX] });
    if (path.endsWith("/index/query")) return json(route, { keys: answer.keys ?? [] });
    if (path.endsWith("/index/scan")) return json(route, { entries: answer.entries ?? {} });
    return route.abort();
  });

  await page.goto("/#/db/shop/collections");
  await page.getByTestId("collection-list").getByRole("button", { name: /^orders / }).click();
  await page.getByRole("tablist", { name: "Collection" }).getByText("Indexes", { exact: true }).click();
  const indexes = page.getByTestId("collection-indexes");
  await expect(indexes.getByText(INDEX)).toBeVisible();
  return indexes;
}

async function runQuery(indexes: Locator): Promise<void> {
  await indexes.getByRole("radio", { name: "Query" }).click();
  await indexes.getByRole("combobox", { name: "Index" }).selectOption(INDEX);
  await indexes.getByPlaceholder("Value to match").fill("open");
  await indexes.getByRole("button", { name: "Query", exact: true }).click();
}

/** Runs a scan and waits for its answer: the text of an empty result is also shown before it. */
async function runScan(page: Page, indexes: Locator): Promise<void> {
  await indexes.getByRole("radio", { name: "Scan" }).click();
  await indexes.getByRole("combobox", { name: "Index" }).selectOption(INDEX);
  await indexes.getByPlaceholder("Start value").fill("a");
  await indexes.getByPlaceholder("End value").fill("z");
  const answered = page.waitForResponse((r) => r.url().includes("/index/scan"));
  const scan = indexes.getByRole("button", { name: "Scan", exact: true });
  await scan.click();
  await (await answered).finished();
  await expect(scan).not.toHaveAttribute("aria-busy", "true");
}

/** The text of each cell of a result table's rows, without its header. */
function cells(table: Locator): Locator {
  return table.getByRole("cell");
}

test.describe("Index results of a collection", () => {
  test.use({
    webMockState: {
      ...defaultWebMockState,
      databases: [{ name: "shop", backend: "pebble", status: "open" }],
    },
  });

  test("a query lists only this collection's documents", async ({ page }) => {
    const indexes = await openIndexes(page, {
      keys: [FOREIGN[0]!, "__col:shop:orders#1/ord-1", ...FOREIGN.slice(1), "__col:shop:orders/ord-2"],
    });
    await runQuery(indexes);

    await expect(cells(indexes.getByTestId("collection-index-query-results"))).toHaveText(["1", "ord-1", "2", "ord-2"]);
  });

  test("a query that finds only foreign keys says that nothing matches", async ({ page }) => {
    const indexes = await openIndexes(page, { keys: FOREIGN });
    await runQuery(indexes);

    await expect(indexes.getByText("No matching entries found.")).toBeVisible();
    await expect(indexes.getByTestId("collection-index-query-results")).toHaveCount(0);
  });

  test("a document ID that holds a slash is shown whole", async ({ page }) => {
    const indexes = await openIndexes(page, { keys: ["__col:shop:orders#1/2026/ord-1", "__col:shop:orders/2026/ord-2"] });
    await runQuery(indexes);

    await expect(cells(indexes.getByTestId("collection-index-query-results"))).toHaveText([
      "1",
      "2026/ord-1",
      "2",
      "2026/ord-2",
    ]);
  });

  test("a scan lists only this collection's documents, and no value without one", async ({ page }) => {
    const indexes = await openIndexes(page, {
      entries: {
        closed: FOREIGN,
        open: ["__col:shop:orders#1/ord-1", ...FOREIGN, "__col:shop:orders/ord-2"],
      },
    });
    await runScan(page, indexes);

    await expect(cells(indexes.getByTestId("collection-index-scan-results"))).toHaveText(["open", "ord-1, ord-2"]);
  });

  test("a scan that finds only foreign keys says that the range is empty", async ({ page }) => {
    const indexes = await openIndexes(page, {
      entries: Object.fromEntries(FOREIGN.map((key, i) => [`v${i}`, [key]])),
    });
    await runScan(page, indexes);

    await expect(indexes.getByText("No entries in range")).toBeVisible();
    await expect(indexes.getByTestId("collection-index-scan-results")).toHaveCount(0);
  });
});
