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
 * Web-mode e2e: a vector ID, vector value or namespace width is sent exactly
 * as typed or refused, never changed on the way. The REST API is mocked via
 * page.route(), which records every request that acts on typed input. Bodies
 * are compared as raw text: parsing one as JSON rounds a large ID and would
 * hide the fault.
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

interface Sent {
  path: string;
  /** The raw request body. */
  body: string;
}

// The answers of the server's vector routes (pkg/api/rest/handlers_vector.go).
const READS: Record<string, unknown> = {
  "/vector/namespaces": { namespaces: [NAMESPACE] },
  "/vector/namespace/info": {
    namespace: NAMESPACE,
    dimension: 3,
    distance_metric: "cosine",
    index_type: "hnsw",
    vector_count: 2,
  },
};
const WRITES: Record<string, unknown> = {
  "/vector/namespace": { success: true, timestamp: 1 },
  "/vector/upsert": { success: true, version: 1, timestamp: 1 },
  "/vector/batch/upsert": { ids: [1], versions: [1], timestamp: 1, success: true, inserted_count: 1 },
  "/vector/batch/delete": { deleted_count: 1, failed_ids: [], timestamp: 1, success: true },
  "/vector/search/by-id": { results: [], query_duration: 1 },
  "/vector/search/similar": { results: [], query_duration: 1 },
  "/vector/search/hybrid": { results: [], query_duration: 1 },
};
// Raw text, as the server writes it: uint64 IDs are JSON numbers.
const LIST = '{"vectors":[{"id":9007199254740993,"metadata":{}},{"id":7,"metadata":{}}],"total_count":2}';

/** Opens the Vectors page on the one namespace; returns the requests sent. */
async function openVectors(page: Page): Promise<Sent[]> {
  const sent: Sent[] = [];
  const answer = (route: Route, body: string): Promise<void> =>
    route.fulfill({ status: 200, contentType: "application/json", body });
  // The database workspace opens on the KV explorer before the Vectors tab.
  await page.route("**/kv/scan**", (route) => answer(route, '{"kvs":[],"more":false}'));
  await page.route("**/kv/revision**", (route) => answer(route, '{"revision":1}'));
  await page.route("**/vector/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(url.pathname.indexOf("/vector/"));
    if (path === "/vector/list") return answer(route, LIST);
    if (path in READS) return answer(route, JSON.stringify(READS[path]));
    if (path in WRITES) {
      sent.push({ path, body: route.request().postData() ?? "" });
      return answer(route, JSON.stringify(WRITES[path]));
    }
    return route.fallback();
  });

  await page.goto("/");
  await page.locator("aside").getByText("default").click();
  await expect(page.locator(".breadcrumbs").getByText("default", { exact: false })).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
  await page.getByRole("tab", { name: "Vectors", exact: true }).click();
  await page.getByTestId("vector-namespace-select").selectOption(NAMESPACE);
  await expect(page.getByTestId("vector-table").getByText("7", { exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
  return sent;
}

async function upsert(page: Page, id: string, values: string): Promise<void> {
  await page.getByRole("button", { name: "Upsert vector" }).first().click();
  const sheet = page.getByTestId("vec-upsert-sheet");
  await sheet.getByTestId("vec-upsert-id").fill(id);
  await sheet.getByTestId("vec-upsert-values").fill(values);
  await sheet.getByRole("button", { name: "Upsert", exact: true }).click();
}

async function openSearch(page: Page): Promise<void> {
  await page.getByRole("tab", { name: "Search" }).click();
  await expect(page.getByTestId("vector-search-card")).toBeVisible();
}

async function createNamespace(page: Page, dimensions: string): Promise<void> {
  await page.getByRole("button", { name: "Create namespace", exact: true }).first().click();
  const sheet = page.getByTestId("vec-ns-create-sheet");
  await sheet.getByTestId("vec-ns-name").fill("wide");
  await sheet.getByTestId("vec-ns-dimensions").fill(dimensions);
  await sheet.getByRole("button", { name: "Create", exact: true }).click();
}

const row = (page: Page, id: string): Locator => page.getByRole("checkbox", { name: `Select ${id}`, exact: true });

test.describe("Vector exact input (web mode)", () => {
  test.use({ webMockState: webState });

  const badIds = [
    { id: "9007199254740993", message: "Vector id 9007199254740993 exceeds the largest exact numeric id (9007199254740991)." },
    { id: "v1", message: 'Vector id "v1" must be a whole number from 1 to 9007199254740991.' },
  ];
  for (const { id, message } of badIds) {
    test(`upsert refuses the ID ${id}`, async ({ page }) => {
      const sent = await openVectors(page);
      await upsert(page, id, "0.1, 0.2, 0.3");
      await expect(page.getByText(message)).toBeVisible({ timeout: LOAD_TIMEOUT });
      expect(sent).toEqual([]);
    });

    test(`search by ID refuses the ID ${id}`, async ({ page }) => {
      const sent = await openVectors(page);
      await openSearch(page);
      await page.getByRole("radio", { name: "By ID" }).click();
      await page.getByTestId("vector-search-id").fill(id);
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await expect(page.getByText(message)).toBeVisible({ timeout: LOAD_TIMEOUT });
      expect(sent).toEqual([]);
    });
  }

  test("upsert refuses a malformed vector value by name", async ({ page }) => {
    const sent = await openVectors(page);
    await upsert(page, "7", "0.1, 1.5x, 0.3");
    await expect(page.getByText("Invalid number: 1.5x")).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(sent).toEqual([]);
  });

  test("hybrid search refuses a malformed vector value by name", async ({ page }) => {
    const sent = await openVectors(page);
    await openSearch(page);
    const card = page.getByTestId("hybrid-search-card");
    await card.getByTestId("hybrid-vector").fill("0.1, 1.5x, 0.3");
    await card.getByRole("button", { name: "Hybrid search" }).click();
    await expect(page.getByText("Invalid number: 1.5x")).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(sent).toEqual([]);
  });

  test("an empty entry in the query vector is refused on submit, not while typing", async ({ page }) => {
    const sent = await openVectors(page);
    await openSearch(page);
    const card = page.getByTestId("vector-search-card");
    await card.getByTestId("vector-search-query").fill("0.1,");
    await expect(card.getByText("Comma-separated numbers.")).toBeVisible();
    await expect(card.getByRole("alert")).toHaveCount(0);

    await card.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByText("Vector entry 2 is empty.")).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(sent).toEqual([]);
  });

  test("upsert sends the ID and the values as typed", async ({ page }) => {
    const sent = await openVectors(page);
    await upsert(page, " 7 ", "0.1, -2, 0.3");
    await expect(page.getByText('Vector "7" upserted')).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.path).toBe("/vector/upsert");
    expect(sent[0]?.body).toMatch(/"id":7[,}]/);
    expect(sent[0]?.body).toContain('"vector":[0.1,-2,0.3]');
  });

  test("search by ID sends the ID without its surrounding spaces", async ({ page }) => {
    const sent = await openVectors(page);
    await openSearch(page);
    await page.getByRole("radio", { name: "By ID" }).click();
    await page.getByTestId("vector-search-id").fill(" 7 ");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect.poll(() => sent.map((s) => s.path)).toEqual(["/vector/search/by-id"]);
    expect(sent[0]?.body).toMatch(/"id":7[,}]/);
  });

  test("the batch sheet's sample is accepted unedited", async ({ page }) => {
    const sent = await openVectors(page);
    await page.getByRole("button", { name: "Batch upsert" }).click();
    await page.getByTestId("vec-batch-sheet").getByRole("button", { name: "Upsert batch" }).click();
    await expect(page.getByText("Batch upsert: 1 succeeded.")).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.path).toBe("/vector/batch/upsert");
    expect(sent[0]?.body).toMatch(/"id":1[,}]/);
  });

  test("bulk delete is refused whole when a listed ID is not exact", async ({ page }) => {
    const sent = await openVectors(page);
    // The list's 9007199254740993 reaches the page already rounded.
    await row(page, "9007199254740992").check();
    await row(page, "7").check();
    await page.getByRole("button", { name: "Delete 2 selected" }).click();

    await expect(
      page.getByText("Vector id 9007199254740992 exceeds the largest exact numeric id (9007199254740991)"),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });
    // Refused before the confirm dialog, so nothing is left to confirm.
    await expect(page.getByTestId("vector-bulk-delete-confirm-confirm")).toBeHidden();
    await expect(row(page, "9007199254740992")).toBeChecked();
    await expect(row(page, "7")).toBeChecked();
    expect(sent).toEqual([]);
  });

  test("bulk delete sends an exact listed ID", async ({ page }) => {
    const sent = await openVectors(page);
    await row(page, "7").check();
    await page.getByRole("button", { name: "Delete 1 selected" }).click();
    await page.getByTestId("vector-bulk-delete-confirm-confirm").click();
    await expect(page.getByText("Deleted 1 vector")).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.path).toBe("/vector/batch/delete");
    expect(sent[0]?.body).toContain('"ids":[7]');
  });

  for (const width of ["1.5", "1e21"]) {
    test(`a namespace of width ${width} is refused`, async ({ page }) => {
      const sent = await openVectors(page);
      await createNamespace(page, width);
      await expect(page.getByText("Dimensions must be a positive integer.")).toBeVisible({ timeout: LOAD_TIMEOUT });
      expect(sent).toEqual([]);
    });
  }

  test("a namespace of width 128 is created with it", async ({ page }) => {
    const sent = await openVectors(page);
    await createNamespace(page, "128");
    await expect(page.getByText('Namespace "wide" created.')).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.path).toBe("/vector/namespace");
    expect(sent[0]?.body).toContain('"dimension":128,');
  });
});
