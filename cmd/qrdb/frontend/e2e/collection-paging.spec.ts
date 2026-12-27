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

// The server lists documents a page at a time (25 when no size is asked for).
// The page must say how many there are and reach every one of them.

import type { Locator, Page, Route } from "@playwright/test";
import { webTest as test, expect, defaultWebMockState } from "./fixtures/web-mode-mock.ts";

const DEFAULT_PAGE_SIZE = 25;

interface CollectionServer {
  /** The document ids of each collection. */
  documents: Map<string, string[]>;
  /** Each list request, as "<collection>:<page_size>", then "@<page_token>" when it had one. */
  lists: string[];
  /** Holds back the document list of the named collection until released. */
  hold: { collection: string; released: Promise<void> } | null;
}

function json(route: Route, body: unknown): Promise<void> {
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

function ids(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${prefix}-${String(i).padStart(3, "0")}`);
}

/** Answers the /v1/collections routes as the server does, from the given collections. */
async function serveCollections(page: Page, sizes: Record<string, number>): Promise<CollectionServer> {
  const server: CollectionServer = {
    documents: new Map(Object.entries(sizes).map(([name, n]) => [name, ids(name, n)])),
    lists: [],
    hold: null,
  };
  const info = (name: string): Record<string, unknown> => ({
    name,
    database: "orders",
    id_strategy: "unix_nano",
    document_count: server.documents.get(name)?.length ?? 0,
    created_at: "2026-01-01T00:00:00Z",
  });

  await page.route("**/v1/collections/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const parts = url.pathname.split("/v1/collections/")[1]!.split("/").map(decodeURIComponent);
    if (parts[0] === "list") return json(route, { collections: [...server.documents.keys()].map(info) });

    const name = parts[1] ?? "";
    const all = server.documents.get(name) ?? [];
    if (parts.length === 2) return json(route, info(name));
    if (parts.length === 4 && method === "DELETE") {
      server.documents.set(name, all.filter((id) => id !== parts[3]));
      return json(route, {});
    }
    if (parts.length !== 3 || method !== "GET") return route.abort();

    const asked = url.searchParams.get("page_size");
    const token = url.searchParams.get("page_token");
    server.lists.push(`${name}:${asked ?? "none"}${token === null ? "" : `@${token}`}`);
    if (server.hold?.collection === name) await server.hold.released;
    const size = asked === null ? DEFAULT_PAGE_SIZE : Number(asked);
    const start = Number(token ?? "0");
    const end = start + size;
    return json(route, {
      documents: all.slice(start, end).map((id) => ({ id, document: { label: id } })),
      ...(end < all.length ? { next_page_token: String(end) } : {}),
      total_count: all.length,
    });
  });
  return server;
}

async function openCollection(page: Page, name: string): Promise<Locator> {
  await page.getByTestId("collection-list").getByRole("button", { name: new RegExp(`^${name} `) }).click();
  const detail = page.getByTestId("collection-detail");
  await expect(detail.getByRole("heading", { name })).toBeVisible();
  return detail;
}

test.describe("Collection document paging", () => {
  test.use({
    webMockState: {
      ...defaultWebMockState,
      databases: [{ name: "orders", backend: "pebble", status: "open" }],
    },
  });

  test("Load more reaches every document", async ({ page }) => {
    await serveCollections(page, { big: 130 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "big");

    await expect(detail.getByText("100 of 130 documents", { exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(detail.getByText("130 documents", { exact: true })).toBeVisible();
    await expect(detail.getByRole("button", { name: "Load more" })).toHaveCount(0);
  });

  test("Load more reads only the next page and keeps the selection", async ({ page }) => {
    const server = await serveCollections(page, { big: 250 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "big");
    await detail.getByRole("checkbox", { name: "Select big-000" }).check();

    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(detail.getByText("200 of 250 documents", { exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(detail.getByText("250 documents", { exact: true })).toBeVisible();

    expect(server.lists).toEqual(["big:100", "big:100@100", "big:100@200"]);
    await expect(detail.getByText("1 selected", { exact: true })).toBeVisible();
    await expect(detail.getByRole("checkbox", { name: "Select big-000" })).toBeChecked();
  });

  test("a document the next page repeats is listed once", async ({ page }) => {
    const server = await serveCollections(page, { big: 130 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "big");
    await expect(detail.getByText("100 of 130 documents", { exact: true })).toBeVisible();

    // Someone else's insert moves every document one place on, so the page
    // after the first 100 starts with one that is already listed.
    server.documents.set("big", ["big-new", ...ids("big", 130)]);
    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(detail.getByText("130 documents", { exact: true })).toBeVisible();
    expect(server.lists.at(-1)).toBe("big:100@100");
  });

  test("a refresh reads the listed documents again from the start", async ({ page }) => {
    const server = await serveCollections(page, { big: 250 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "big");
    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(detail.getByText("200 of 250 documents", { exact: true })).toBeVisible();

    server.documents.set("big", ids("big", 251));
    await detail.getByRole("button", { name: "Refresh documents" }).click();
    await expect(detail.getByText("200 of 251 documents", { exact: true })).toBeVisible();
    expect(server.lists.at(-1)).toBe("big:200");
  });

  test("a delete between two pages skips no document", async ({ page }) => {
    const server = await serveCollections(page, { big: 250 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "big");
    await expect(detail.getByText("100 of 250 documents", { exact: true })).toBeVisible();
    await detail.getByRole("checkbox", { name: "Select big-000" }).check();
    await detail.getByRole("button", { name: "Delete 1 selected" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();

    await expect(detail.getByText("100 of 249 documents", { exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Load more" }).click();
    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(detail.getByText("249 documents", { exact: true })).toBeVisible();
    expect(server.lists).toEqual(["big:100", "big:100", "big:100@100", "big:100@200"]);
  });

  test("a late Load more of the collection left behind adds nothing", async ({ page }) => {
    const server = await serveCollections(page, { slow: 130, small: 3 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "slow");
    await expect(detail.getByText("100 of 130 documents", { exact: true })).toBeVisible();
    let release = (): void => {};
    server.hold = { collection: "slow", released: new Promise<void>((resolve) => (release = resolve)) };
    const late = page.waitForResponse((r) => r.url().includes("/orders/slow/documents"));
    await detail.getByRole("button", { name: "Load more" }).click();
    await openCollection(page, "small");
    await expect(detail.getByText("3 documents", { exact: true })).toBeVisible();

    release();
    await (await late).finished();
    await expect(detail.getByText("3 documents", { exact: true })).toBeVisible();
    await expect(detail.getByRole("button", { name: "Load more" })).toHaveCount(0);
    expect(server.lists).toEqual(["slow:100", "slow:100@100", "small:100"]);
  });

  test("another collection starts at the first page again", async ({ page }) => {
    const server = await serveCollections(page, { big: 250, other: 120 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "big");
    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(detail.getByText("200 of 250 documents", { exact: true })).toBeVisible();

    await openCollection(page, "other");
    await expect(detail.getByText("100 of 120 documents", { exact: true })).toBeVisible();
    expect(server.lists.at(-1)).toBe("other:100");
  });

  test("a delete after Load more keeps the longer list", async ({ page }) => {
    const server = await serveCollections(page, { big: 130 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "big");
    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(detail.getByText("130 documents", { exact: true })).toBeVisible();

    await detail.getByRole("checkbox", { name: "Select big-000" }).check();
    await detail.getByRole("button", { name: "Delete 1 selected" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();

    await expect(detail.getByText("129 documents", { exact: true })).toBeVisible();
    // The collection's own count in the list follows, and the list stays long.
    await expect(page.getByTestId("collection-list").getByText("129 docs")).toBeVisible();
    await expect(detail.getByText("129 documents", { exact: true })).toBeVisible();
    expect(server.lists.at(-1)).toBe("big:130");
  });

  test("a failed Load more keeps the documents already listed", async ({ page }) => {
    await serveCollections(page, { big: 130 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "big");
    await expect(detail.getByText("100 of 130 documents", { exact: true })).toBeVisible();
    await detail.getByRole("checkbox", { name: "Select big-000" }).check();

    await page.route("**/v1/collections/orders/big/documents?*", (route) =>
      route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: "page refused" }),
      }),
    );
    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(page.getByText(/page refused/)).toBeVisible();
    await expect(detail.getByText("100 of 130 documents", { exact: true })).toBeVisible();
    await expect(detail.getByRole("button", { name: "Load more" })).toBeVisible();
    await expect(detail.getByRole("checkbox", { name: "Select big-000" })).toBeChecked();

    // The same page can be asked for again.
    await page.unroute("**/v1/collections/orders/big/documents?*");
    await detail.getByRole("button", { name: "Load more" }).click();
    await expect(detail.getByText("130 documents", { exact: true })).toBeVisible();
  });

  test("a small collection has no Load more", async ({ page }) => {
    await serveCollections(page, { small: 3 });
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "small");

    await expect(detail.getByText("3 documents", { exact: true })).toBeVisible();
    await expect(detail.getByRole("button", { name: "Load more" })).toHaveCount(0);
  });

  test("a late answer for the collection left behind changes nothing", async ({ page }) => {
    const server = await serveCollections(page, { slow: 130, small: 3 });
    let release = (): void => {};
    server.hold = { collection: "slow", released: new Promise<void>((resolve) => (release = resolve)) };
    await page.goto("/#/db/orders/collections");
    const detail = await openCollection(page, "slow");
    await openCollection(page, "small");
    await expect(detail.getByText("3 documents", { exact: true })).toBeVisible();
    await detail.getByRole("checkbox", { name: "Select small-001" }).check();

    const late = page.waitForResponse((r) => r.url().includes("/orders/slow/documents"));
    release();
    await (await late).finished();

    await expect(detail.getByText("1 selected", { exact: true })).toBeVisible();
    await expect(detail.getByText("3 documents", { exact: true })).toBeVisible();
    await expect(detail.getByRole("checkbox", { name: "Select small-001" })).toBeChecked();
    await expect(detail.getByRole("button", { name: "Load more" })).toHaveCount(0);
  });
});
