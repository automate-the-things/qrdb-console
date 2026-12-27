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

// The data pages act on the database that is open, and say what an operation
// does: a collection's indexes belong to that database, a range operation of a
// batch reads, and a list belongs to the database it was asked for.

import type { Locator, Page, Route } from "@playwright/test";
import { test, expect, secondLaunchEmbeddedState } from "./fixtures/wails-mock.ts";
import { webTest, defaultWebMockState } from "./fixtures/web-mode-mock.ts";

const RANGE_TEXT = "Reads the keys from Key up to Range end. It deletes nothing.";
const INDEX_METHODS = ["Create", "List", "Drop", "Query", "Scan"];

interface IndexCall {
  method: string;
  database: unknown;
}

/** Records the database of every IndexBinding call, then runs the mock's own method. */
async function recordIndexCalls(page: Page): Promise<void> {
  await page.addInitScript((methods: string[]) => {
    type Method = (...args: unknown[]) => Promise<unknown>;
    const w = window as unknown as {
      __indexCalls: IndexCall[];
      go: { main: { IndexBinding: Record<string, Method> } };
    };
    w.__indexCalls = [];
    // Replace the methods, not the object: CollectionBinding uses its store.
    const binding = w.go.main.IndexBinding;
    for (const method of methods) {
      const original = binding[method]!;
      binding[method] = (...args) => {
        w.__indexCalls.push({ method, database: args[0] });
        return original(...args);
      };
    }
  }, INDEX_METHODS);
}

async function indexCalls(page: Page): Promise<IndexCall[]> {
  return page.evaluate(() => (window as unknown as { __indexCalls: IndexCall[] }).__indexCalls);
}

function json(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

function collectionInfo(database: string, name: string): Record<string, unknown> {
  return {
    name,
    database,
    id_strategy: "unix_nano",
    document_count: 0,
    created_at: "2026-01-01T00:00:00Z",
  };
}

/** Opens the Indexes tab of the only collection listed, "customers". */
async function openIndexes(page: Page): Promise<Locator> {
  await page.getByTestId("collection-list").getByRole("button", { name: /^customers / }).click();
  await page.getByRole("tablist", { name: "Collection" }).getByText("Indexes", { exact: true }).click();
  const indexes = page.getByTestId("collection-indexes");
  await expect(indexes).toBeVisible();
  return indexes;
}

test.describe("Data page scope on the desktop client", () => {
  test.use({
    mockState: {
      ...secondLaunchEmbeddedState,
      databases: [
        { name: "orders", backend: "pebble", status: "open" },
        { name: "billing", backend: "pebble", status: "open" },
      ],
    },
  });

  test("a collection's index calls name the open database", async ({ page }) => {
    await recordIndexCalls(page);
    await page.goto("/#/db/orders/collections");
    await page.getByRole("button", { name: "Create collection" }).click();
    await page.getByPlaceholder("Enter collection name").fill("customers");
    await page.getByRole("button", { name: "Create", exact: true }).last().click();
    const indexes = await openIndexes(page);

    await indexes.getByRole("button", { name: "Create index" }).click();
    const sheet = page.getByTestId("collection-index-create-sheet");
    await sheet.getByPlaceholder("Field name").fill("email");
    await sheet.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByTestId("collection-index-table").getByText("orders.customers.email")).toBeVisible();

    await indexes.getByRole("radio", { name: "Query" }).click();
    await indexes.getByRole("combobox", { name: "Index" }).selectOption("orders.customers.email");
    await indexes.getByPlaceholder("Value to match").fill("a@example.com");
    await indexes.getByRole("button", { name: "Query", exact: true }).click();
    await expect(indexes.getByText("No matching entries found.")).toBeVisible();

    await indexes.getByRole("radio", { name: "Scan" }).click();
    await indexes.getByRole("combobox", { name: "Index" }).selectOption("orders.customers.email");
    await indexes.getByPlaceholder("Start value").fill("a");
    await indexes.getByPlaceholder("End value").fill("b");
    await indexes.getByRole("button", { name: "Scan", exact: true }).click();
    await expect.poll(async () => (await indexCalls(page)).map((c) => c.method)).toContain("Scan");

    await indexes.getByRole("radio", { name: "Manage" }).click();
    await indexes.getByRole("button", { name: "Drop" }).click();
    await page.getByTestId("collection-index-drop-confirm").getByRole("button", { name: "Drop" }).click();
    await expect(indexes.getByText("No indexes defined.", { exact: false })).toBeVisible();

    const calls = await indexCalls(page);
    expect([...new Set(calls.map((c) => c.method))].sort()).toEqual([...INDEX_METHODS].sort());
    expect(calls.filter((c) => c.database !== "orders")).toEqual([]);
  });

  test("a batch offers a range that reads, and no range delete", async ({ page }) => {
    await page.goto("/#/db/orders/batch");
    await page.getByRole("button", { name: "Add operation" }).click();
    const type = page.getByTestId("batch-op-type");
    await expect(type.locator("option")).toHaveText(["put", "get", "delete", "range"]);
    await expect(page.getByText(RANGE_TEXT)).toHaveCount(0);

    await type.selectOption({ label: "range" });
    await expect(page.getByText(RANGE_TEXT)).toBeVisible();
    await expect(page.getByTestId("batch-op-range-end")).toBeVisible();
  });

  test("a late failure of another database's list keeps this one's collections", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as {
        __failOrders: () => void;
        go: { main: { CollectionBinding: { List: (database: string) => Promise<unknown> } } };
      };
      w.go.main.CollectionBinding.List = (database) =>
        database === "orders"
          ? new Promise((_resolve, reject) => {
              w.__failOrders = () => reject(new Error("orders cannot be read"));
            })
          : Promise.resolve({
              collections: [
                {
                  name: "invoices",
                  database,
                  id_strategy: "unix_nano",
                  document_count: 0,
                  created_at: "2026-01-01T00:00:00Z",
                },
              ],
            });
    });
    await page.goto("/#/db/orders/collections");
    const list = page.getByTestId("collection-list");
    await expect(list).toBeVisible();
    await page.waitForFunction(() => "__failOrders" in window);
    await page.evaluate(() => {
      location.hash = "#/db/billing/collections";
    });
    await expect(list.getByText("invoices")).toBeVisible();

    await page.evaluate(async () => {
      (window as unknown as { __failOrders: () => void }).__failOrders();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    // Counted once: a toast leaves by itself, so a retried check would pass late.
    expect(await page.getByText("orders cannot be read").count()).toBe(0);
    await expect(list.getByText("invoices")).toBeVisible();
    await expect(page.getByText("No collections found.")).toHaveCount(0);
  });
});

webTest.describe("Data page scope in the browser", () => {
  webTest.use({
    webMockState: {
      ...defaultWebMockState,
      databases: [{ name: "orders", backend: "pebble", status: "open" }],
    },
  });

  /** Answers the collection routes and the index list; returns the database header of each index call. */
  async function serveIndexes(page: Page): Promise<string[]> {
    const databases: string[] = [];
    await page.route("**/v1/collections/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/list")) {
        return json(route, 200, { collections: [collectionInfo("orders", "customers")] });
      }
      if (path.endsWith("/documents")) return json(route, 200, { documents: [], total_count: 0 });
      return json(route, 200, collectionInfo("orders", "customers"));
    });
    await page.route("**/index/**", (route) => {
      const request = route.request();
      databases.push(`${new URL(request.url()).pathname.split("/").at(-1)}:${request.headers()["x-qrdb-database"]}`);
      if (request.url().endsWith("/index/create")) {
        return json(route, 409, { error: "the value a@example.com is stored under more than one key" });
      }
      return json(route, 200, { names: ["orders.customers.email"] });
    });
    return databases;
  }

  webTest("index calls carry the open database, and a refusal is shown as worded", async ({ page }) => {
    const databases = await serveIndexes(page);
    await page.goto("/#/db/orders/collections");
    const indexes = await openIndexes(page);
    await expect(indexes.getByText("orders.customers.email")).toBeVisible();

    await indexes.getByRole("button", { name: "Create index" }).click();
    const sheet = page.getByTestId("collection-index-create-sheet");
    await sheet.getByPlaceholder("Field name").fill("mail");
    await sheet.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByText("the value a@example.com is stored under more than one key")).toBeVisible();
    await expect(sheet).toBeVisible();

    expect(databases).toEqual(["list:orders", "create:orders"]);
  });

  webTest("the index texts say what an index covers and how a scan reads it", async ({ page }) => {
    await serveIndexes(page);
    await page.goto("/#/db/orders/collections");
    const indexes = await openIndexes(page);
    await indexes.getByRole("radio", { name: "Scan" }).click();
    await expect(indexes.getByText("in the index's own order")).toBeVisible();
    await expect(indexes.getByText("lexicographic")).toHaveCount(0);

    await indexes.getByRole("radio", { name: "Manage" }).click();
    await indexes.getByRole("button", { name: "Create index" }).click();
    const sheet = page.getByTestId("collection-index-create-sheet");
    await expect(
      sheet.getByText("The index covers every key of the database, not only this collection."),
    ).toBeVisible();
    await expect(sheet.getByText("No two documents in this database may share a value for this field")).toBeVisible();
  });

  webTest("opening Batch in a browser shows the default codec and no error", async ({ page }) => {
    await page.goto("/#/db/orders/batch");
    await expect(page.getByTestId("batch-codecs-fallback")).toBeVisible();
    await expect(page.getByTestId("batch-codec")).toHaveText(["json"]);
    // Counted once: a toast leaves by itself, so a retried check would pass late.
    expect(await page.getByRole("alert").count()).toBe(0);
  });
});
