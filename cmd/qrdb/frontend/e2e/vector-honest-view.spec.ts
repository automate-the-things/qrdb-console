/**
 * Copyright (c) 2026 Jeremy Hahn
 * Copyright (c) 2026 Automate The Things, LLC
 *
 * This file is part of qrdb-console.
 *
 * qrdb-console is dual-licensed:
 *
 * 1. GNU Affero General Public License v3.0 (AGPL-3.0)
 *    See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html
 *
 * 2. Commercial License
 *    Contact licensing@automatethethings.com for commercial licensing options.
 *
 * Web-mode e2e: the Vectors page says when a list is cut or failed to load,
 * loads the rest of a vector list, and shows the index figures the server
 * sends. The REST API is mocked via page.route() with the server's answers.
 */

import type { Locator, Page, Route } from "@playwright/test";
import { webTest as test, expect, type WebMockState } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;
const NAMESPACE = "docs";

const webState: WebMockState = {
  sealStatus: {
    sealed: false,
    initialized: true,
    strategy: "none",
    hardware_backed: false,
    initialized_at: "2026-01-01T00:00:00Z",
  },
  databases: [{ name: "default", backend: "pebble", status: "open" }],
};

/** What the mocked server answers, and what it was asked. */
interface Server {
  namespaces: string[];
  namespaceTotal: number;
  failNamespaces: boolean;
  failList: boolean;
  stats: Record<string, unknown>;
  /** A vector list answer as raw text: uint64 IDs and cursors are JSON numbers. */
  list: (cursor: string | null) => string | Promise<string>;
  /** The cursor of every list request, null for a first page. */
  cursors: (string | null)[];
}

/** A list answer of the IDs from..to, with the cursor of the next page if any. */
function listOf(from: number, to: number, nextCursor?: string): string {
  const vectors = Array.from({ length: to - from + 1 }, (_, i) => `{"id":${from + i},"metadata":{}}`);
  const next = nextCursor === undefined ? "" : `,"next_cursor":${nextCursor}`;
  return `{"vectors":[${vectors.join(",")}],"total_count":${vectors.length}${next}}`;
}

/** Opens the Vectors page with no namespace selected. */
async function openVectors(page: Page, overrides: Partial<Server> = {}): Promise<Server> {
  const server: Server = {
    namespaces: [NAMESPACE],
    namespaceTotal: 1,
    failNamespaces: false,
    failList: false,
    stats: {},
    list: () => listOf(1, 2),
    cursors: [],
    ...overrides,
  };
  const answer = (route: Route, body: string, status = 200): Promise<void> =>
    route.fulfill({ status, contentType: "application/json", body });
  // The database workspace opens on the KV explorer before the Vectors tab.
  await page.route("**/kv/scan**", (route) => answer(route, '{"kvs":[],"more":false}'));
  await page.route("**/kv/revision**", (route) => answer(route, '{"revision":1}'));
  await page.route("**/vector/**", async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname.slice(url.pathname.indexOf("/vector/"))) {
      case "/vector/namespaces":
        if (server.failNamespaces) return answer(route, '{"error":"namespace store down"}', 500);
        return answer(route, JSON.stringify({ namespaces: server.namespaces, total_count: server.namespaceTotal }));
      case "/vector/namespace/info":
        return answer(
          route,
          JSON.stringify({ namespace: NAMESPACE, dimension: 3, distance_metric: "cosine", index_type: "hnsw", vector_count: 2 }),
        );
      case "/vector/list": {
        const cursor = url.searchParams.get("cursor");
        server.cursors.push(cursor);
        if (server.failList) return answer(route, '{"error":"vector store down"}', 500);
        return answer(route, await server.list(cursor));
      }
      case "/vector/index/stats":
        return answer(route, JSON.stringify(server.stats));
      case "/vector/upsert":
        return answer(route, '{"success":true,"version":1,"timestamp":1}');
      default:
        return route.fallback();
    }
  });

  await page.goto("/");
  await page.locator("aside").getByText("default").click();
  await expect(page.locator(".breadcrumbs").getByText("default", { exact: false })).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
  await page.getByRole("tab", { name: "Vectors", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Vector store", exact: true })).toBeVisible();
  return server;
}

async function selectNamespace(page: Page): Promise<void> {
  await page.getByTestId("vector-namespace-select").selectOption(NAMESPACE);
}

async function upsert(page: Page, id: string): Promise<void> {
  await page.getByRole("button", { name: "Upsert vector" }).first().click();
  const sheet = page.getByTestId("vec-upsert-sheet");
  await sheet.getByTestId("vec-upsert-id").fill(id);
  await sheet.getByTestId("vec-upsert-values").fill("0.1, 0.2, 0.3");
  await sheet.getByRole("button", { name: "Upsert", exact: true }).click();
}

async function loadStats(page: Page): Promise<Locator> {
  await selectNamespace(page);
  await page.getByRole("tab", { name: "Maintenance" }).click();
  await page.getByRole("button", { name: "Load stats" }).click();
  const list = page.getByTestId("vector-stats-list");
  await expect(list).toBeVisible();
  return list;
}

const row = (page: Page, id: string): Locator => page.getByRole("checkbox", { name: `Select ${id}`, exact: true });
const loadMore = (page: Page): Locator => page.getByRole("button", { name: "Load more", exact: true });
const retry = (page: Page): Promise<void> => page.getByRole("button", { name: "Retry", exact: true }).click();

/** A promise and the function that settles it. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open = (): void => {};
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { wait, open };
}

test.describe("Vector honest view (web mode)", () => {
  test.use({ webMockState: webState });

  test("the index statistics show the server's count and metric, and no rebuild time", async ({ page }) => {
    await openVectors(page, {
      stats: { namespace: NAMESPACE, vector_count: 42, dimension: 3, index_type: "hnsw", distance_metric: "cosine" },
    });
    const list = await loadStats(page);
    await expect(list.getByTestId("vector-stats-total")).toHaveText("42");
    await expect(list.getByText("Distance metric", { exact: true })).toBeVisible();
    await expect(list.getByTestId("vector-stats-metric")).toHaveText("Cosine");
    await expect(list.getByText("Last rebuilt")).toHaveCount(0);
  });

  test("index statistics without a count or a metric do not invent them", async ({ page }) => {
    await openVectors(page, { stats: {} });
    const list = await loadStats(page);
    await expect(list.getByTestId("vector-stats-total")).toHaveText("unknown");
    await expect(list.getByText("Distance metric", { exact: true })).toHaveCount(0);
  });

  test("Load more sends the cursor, adds the rows and keeps the selection", async ({ page }) => {
    const server = await openVectors(page, {
      list: (cursor) => (cursor === null ? listOf(1, 100, "100") : listOf(101, 130)),
    });
    await selectNamespace(page);
    await expect(page.getByText("100 vectors are listed. There are more.")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await row(page, "1").check();

    await loadMore(page).click();
    await expect(loadMore(page)).toHaveCount(0);
    expect(server.cursors).toEqual([null, "100"]);
    await expect(row(page, "1")).toBeChecked();
    await expect(page.getByText("1 selected", { exact: true })).toBeVisible();
    await page.getByLabel("Select all rows").check();
    await expect(page.getByText("130 selected", { exact: true })).toBeVisible();

    // A reload after a write starts from the first page again.
    await upsert(page, "7");
    await expect(page.getByText("100 vectors are listed. There are more.")).toBeVisible();
    expect(server.cursors).toEqual([null, "100", null]);
  });

  test("after a refresh that failed, Load more waits until the list is read again", async ({ page }) => {
    const server = await openVectors(page, {
      list: (cursor) => (cursor === null ? listOf(1, 10, "10") : listOf(11, 20)),
    });
    await selectNamespace(page);
    await expect(loadMore(page)).toBeEnabled({ timeout: LOAD_TIMEOUT });

    // The rows are old now: a new page would not belong to them.
    server.failList = true;
    const refresh = page.getByRole("button", { name: "Refresh", exact: true });
    await refresh.click();
    await expect(page.getByText("Could not refresh the vectors. This is the last list that loaded.")).toBeVisible();
    await expect(row(page, "10")).toBeVisible();
    await expect(loadMore(page)).toBeDisabled();

    server.failList = false;
    await refresh.click();
    await expect(loadMore(page)).toBeEnabled();
    await loadMore(page).click();
    await expect(row(page, "20")).toBeVisible();
    expect(server.cursors).toEqual([null, null, null, "10"]);
  });

  test("a cursor that is not exact is not sent, and the list says it is cut", async ({ page }) => {
    const server = await openVectors(page, { list: () => listOf(1, 100, "9007199254740993") });
    await selectNamespace(page);
    await expect(page.getByText("100 vectors are listed. There are more, but this page cannot ask for them exactly.")).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });
    await expect(loadMore(page)).toHaveCount(0);
    expect(server.cursors).toEqual([null]);
  });

  test("a page that arrives after a reload started is dropped", async ({ page }) => {
    const second = gate();
    const server = await openVectors(page, {
      list: async (cursor) => {
        if (cursor === null) return listOf(1, 10, "10");
        await second.wait;
        return listOf(11, 20);
      },
    });
    await selectNamespace(page);
    await expect(row(page, "10")).toBeVisible({ timeout: LOAD_TIMEOUT });
    const late = page.waitForResponse((r) => r.url().includes("cursor=10"));
    await loadMore(page).click();
    await expect.poll(() => server.cursors.length).toBe(2);
    await upsert(page, "7");
    await expect.poll(() => server.cursors.length).toBe(3);
    await expect(loadMore(page)).toBeEnabled();
    second.open();
    await (await late).finished();
    await page.getByLabel("Select all rows").check();
    await expect(page.getByText("10 selected", { exact: true })).toBeVisible();
    await expect(row(page, "11")).toHaveCount(0);
  });

  test("a late first list does not replace the one read after an upsert", async ({ page }) => {
    const first = gate();
    let calls = 0;
    const server = await openVectors(page, {
      list: async () => {
        calls++;
        if (calls > 1) return listOf(1, 3);
        await first.wait;
        return listOf(1, 2);
      },
    });
    const late = page.waitForResponse((r) => r.url().includes("/vector/list"));
    await selectNamespace(page);
    await expect.poll(() => server.cursors.length).toBe(1);
    await upsert(page, "3");
    await expect(row(page, "3")).toBeVisible({ timeout: LOAD_TIMEOUT });
    const reloaded = await late;
    // `late` settles on the first list to answer, which is the reload.
    expect(reloaded.status()).toBe(200);
    const released = page.waitForResponse((r) => r.url().includes("/vector/list"));
    first.open();
    await (await released).finished();
    await page.getByLabel("Select all rows").check();
    await expect(page.getByText("3 selected", { exact: true })).toBeVisible();
    await expect(row(page, "3")).toBeVisible();
  });

  test("IDs that round to one number are listed apart", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await openVectors(page, {
      list: () => '{"vectors":[{"id":9007199254740992},{"id":9007199254740993},{"id":7}],"total_count":3}',
    });
    await selectNamespace(page);
    await expect(row(page, "7")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("vector-table-row")).toHaveCount(3);
    expect(errors).toEqual([]);
  });

  for (const { total, cut } of [
    { total: 130, cut: true },
    { total: 100, cut: false },
  ]) {
    test(`100 namespaces of ${total} are ${cut ? "" : "not "}said to be cut`, async ({ page }) => {
      const namespaces = Array.from({ length: 100 }, (_, i) => `ns${String(i).padStart(3, "0")}`);
      await openVectors(page, { namespaces, namespaceTotal: total });
      await expect(page.getByTestId("vector-namespace-table").getByText("ns000", { exact: true })).toBeVisible({
        timeout: LOAD_TIMEOUT,
      });
      await expect(page.getByText("The first 100 namespaces are listed")).toHaveCount(cut ? 1 : 0);
    });
  }

  test("a failed first namespace load is shown as failed, and Retry recovers", async ({ page }) => {
    const server = await openVectors(page, { failNamespaces: true });
    const failed = page.getByRole("heading", { name: "Could not load namespaces" });
    await expect(failed).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByText("No namespaces found")).toHaveCount(0);

    server.failNamespaces = false;
    await retry(page);
    const table = page.getByTestId("vector-namespace-table");
    await expect(table.getByText(NAMESPACE, { exact: true })).toBeVisible();
    await expect(failed).toHaveCount(0);

    // A later failure keeps the list, marked as old.
    server.failNamespaces = true;
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.getByText("Could not refresh the namespaces. This is the last list that loaded.")).toBeVisible();
    await expect(table.getByText(NAMESPACE, { exact: true })).toBeVisible();
  });

  test("a failed vector list is shown as failed, and Retry recovers", async ({ page }) => {
    const server = await openVectors(page, { failList: true });
    await selectNamespace(page);
    const failed = page.getByRole("heading", { name: "Could not load vectors" });
    await expect(failed).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByText("No vectors", { exact: true })).toHaveCount(0);

    server.failList = false;
    await retry(page);
    await expect(row(page, "2")).toBeVisible();
    await expect(failed).toHaveCount(0);

    // A later failure keeps the rows, marked as old.
    server.failList = true;
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.getByText("Could not refresh the vectors. This is the last list that loaded.")).toBeVisible();
    await expect(row(page, "2")).toBeVisible();
  });
});

test.describe("Vectors across databases (web mode)", () => {
  test.use({
    webMockState: { ...webState, databases: [...webState.databases!, { name: "archive", backend: "pebble", status: "open" }] },
  });

  test("a failed load never leaves another database's list", async ({ page }) => {
    const server = await openVectors(page);
    await page.locator("aside").getByText("archive").click();
    await expect(page.locator(".breadcrumbs").getByText("archive", { exact: false })).toBeVisible();
    server.namespaces = ["archive-only"];
    await page.getByRole("tab", { name: "Vectors", exact: true }).click();
    const row = page.getByTestId("vector-namespace-table-row");
    await expect(row).toHaveText(/archive-only/);

    // Back to the first database's page, past the second one's opening tab.
    server.failNamespaces = true;
    await page.evaluate(() => history.go(-2));
    await expect(page.locator(".breadcrumbs").getByText("default", { exact: false })).toBeVisible();
    await expect(page.getByText("Could not load namespaces", { exact: true })).toBeVisible();
    await expect(row).toHaveCount(0);
  });
});
