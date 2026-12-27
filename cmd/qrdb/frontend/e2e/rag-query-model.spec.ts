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
 * The RAG page in the browser: a query sends the model and provider the user
 * names, so documents ingested with them can be queried, and a document list
 * that failed to load is shown as failed, not as an empty namespace.
 */

import type { Page, Route } from "@playwright/test";
import { webTest as test, expect, type WebMockState } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;
const LIST_FAILED = "Could not load the documents";

const webState: WebMockState = {
  sealStatus: {
    sealed: false,
    initialized: true,
    strategy: "none",
    hardware_backed: false,
    initialized_at: "2026-01-01T00:00:00Z",
  },
  databases: [{ name: "rag-db", backend: "pebble", status: "open" }],
};

interface RAGServer {
  /** Whether the documents route answers 500 for this request. */
  failList: (params: URLSearchParams) => boolean;
  readonly queries: Record<string, unknown>[];
}

function json(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

/** Serves `total` documents in namespace "default" and none in any other. */
async function mockRAG(page: Page, total: number): Promise<RAGServer> {
  const server: RAGServer = { failList: () => false, queries: [] };

  // The database workspace opens on the KV explorer before the RAG tab.
  await page.route("**/kv/scan**", (route) => json(route, 200, { kvs: [], more: false }));
  await page.route("**/kv/revision**", (route) => json(route, 200, { revision: 1 }));

  await page.route("**/v1/rag/documents**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (server.failList(params)) return json(route, 500, { error: "storage read failed" });
    const count = params.get("namespace") === "default" ? total : 0;
    const docs = Array.from({ length: count }, (_, i) => ({
      id: `doc-${String(i).padStart(2, "0")}`,
      namespace: "default",
      chunk_count: 1,
    }));
    const offset = Number(params.get("offset") ?? "0");
    const limit = Number(params.get("limit") ?? "25");
    return json(route, 200, { documents: docs.slice(offset, offset + limit), total: count });
  });

  await page.route("**/v1/rag/query", (route) => {
    server.queries.push(route.request().postDataJSON() as Record<string, unknown>);
    return json(route, 200, {
      results: [{ chunk_text: "best match", score: 0.91, document_id: "doc-00", chunk_index: 0 }],
    });
  });

  return server;
}

async function openRAG(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator("aside").getByText("rag-db").click();
  await page.getByRole("tab", { name: "RAG", exact: true }).click();
  await expect(page.getByTestId("rag-view")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

/** The failed state stands alone: no count, table, range or empty state. */
async function expectListFailed(page: Page): Promise<void> {
  const failed = page.getByTestId("rag-list-failed");
  await expect(failed.getByRole("heading", { name: LIST_FAILED })).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(failed.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(failed).not.toContainText("storage read failed");
  await expect(page.getByText("No documents")).toHaveCount(0);
  await expect(page.getByTestId("rag-total")).toHaveCount(0);
  await expect(page.getByTestId("rag-documents")).toHaveCount(0);
  await expect(page.getByTestId("rag-page-range")).toHaveCount(0);
}

test.describe("RAG query model and provider (web)", () => {
  test.use({ webMockState: webState });

  test("a query sends the model and provider that are filled in", async ({ page }) => {
    const server = await mockRAG(page, 1);
    await openRAG(page);
    await page.getByTestId("rag-query-text").fill("how is data kept safe");
    await page.getByLabel("Query model").fill(" nomic-embed-text ");
    await page.getByLabel("Query provider").fill("ollama");
    await page.getByTestId("rag-run-query").click();

    await expect(page.getByTestId("rag-result")).toHaveCount(1);
    expect(server.queries).toEqual([
      {
        query: "how is data kept safe",
        namespace: "default",
        top_k: 5,
        model: "nomic-embed-text",
        provider: "ollama",
      },
    ]);
  });

  test("a query sends neither key when they are left empty", async ({ page }) => {
    const server = await mockRAG(page, 1);
    await openRAG(page);
    await expect(page.getByTestId("rag-query-model")).toHaveValue("");
    await expect(page.getByTestId("rag-query-provider")).toHaveValue("");
    await page.getByTestId("rag-query-text").fill("how is data kept safe");
    await page.getByTestId("rag-run-query").click();

    await expect(page.getByTestId("rag-result")).toHaveCount(1);
    expect(server.queries).toEqual([{ query: "how is data kept safe", namespace: "default", top_k: 5 }]);
  });
});

test.describe("RAG document list that fails to load (web)", () => {
  test.use({ webMockState: webState });

  test("shows the failed state on the first load, and Retry lists the documents", async ({ page }) => {
    const server = await mockRAG(page, 1);
    server.failList = () => true;
    await openRAG(page);
    await expectListFailed(page);

    server.failList = () => false;
    await page.getByTestId("rag-list-failed").getByRole("button", { name: "Retry" }).click();
    await expect(page.getByTestId("rag-documents").getByText("doc-00", { exact: true })).toBeVisible();
    await expect(page.getByTestId("rag-total")).toHaveText("total 1");
    await expect(page.getByTestId("rag-list-failed")).toHaveCount(0);
  });

  test("shows the failed state for another namespace", async ({ page }) => {
    const server = await mockRAG(page, 1);
    server.failList = (params) => params.get("namespace") !== "default";
    await openRAG(page);
    await expect(page.getByTestId("rag-total")).toHaveText("total 1");

    await page.getByTestId("rag-namespace").fill("other");
    await page.getByTestId("rag-load-namespace").click();
    await expectListFailed(page);
  });

  test("shows the failed state for another page, not the rows of the page before", async ({ page }) => {
    const server = await mockRAG(page, 30);
    server.failList = (params) => params.get("offset") === "25";
    await openRAG(page);
    await expect(page.getByTestId("rag-page-range")).toHaveText("1–25 of 30");

    await page.getByTestId("rag-next-page").click();
    await expectListFailed(page);

    server.failList = () => false;
    await page.getByTestId("rag-list-failed").getByRole("button", { name: "Retry" }).click();
    await expect(page.getByTestId("rag-page-range")).toHaveText("26–30 of 30");
  });
});
