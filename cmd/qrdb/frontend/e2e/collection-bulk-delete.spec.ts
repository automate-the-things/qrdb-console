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

// A delete that is answered after another database was opened: both databases
// have a collection of the same name with documents of the same ids, so a
// delete or a reload in the wrong one would find what it asks for.

import type { Locator, Page, Route } from "@playwright/test";
import { webTest as test, expect, defaultWebMockState } from "./fixtures/web-mode-mock.ts";

const COLLECTION = "invoices";
const IDS = ["doc-1", "doc-2", "doc-3"];

interface HeldServer {
  /** The deletes sent, as "<database>/<collection>/<id>". */
  deletes: string[];
  /** The requests for the second database, of any kind. */
  stock: string[];
  /** Lets the held deletes be answered. */
  release: () => void;
}

function json(route: Route, body: unknown): Promise<void> {
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

/** Answers the collection routes of both databases and holds every delete until released. */
async function holdDeletes(page: Page): Promise<HeldServer> {
  let release = (): void => undefined;
  const released = new Promise<void>((done) => (release = done));
  const server: HeldServer = { deletes: [], stock: [], release };
  const info = (database: string): Record<string, unknown> => ({
    name: COLLECTION,
    database,
    id_strategy: "unix_nano",
    document_count: IDS.length,
    created_at: "2026-01-01T00:00:00Z",
  });

  await page.route("**/v1/collections/**", async (route) => {
    const request = route.request();
    const parts = new URL(request.url()).pathname.split("/v1/collections/")[1]!.split("/").map(decodeURIComponent);
    const [database = "", collection = "", , id] = parts;
    if (database === "list") return json(route, { collections: [info("orders")] });
    if (database === "stock") server.stock.push(`${request.method()} ${parts.join("/")}`);
    if (parts.length === 2) return json(route, info(database));
    if (id !== undefined && request.method() === "DELETE") {
      server.deletes.push(`${database}/${collection}/${id}`);
      await released;
      return json(route, {});
    }
    if (request.method() !== "GET") return route.abort();
    const document = (name: string): Record<string, unknown> => ({ id: name, document: { place: `${database} ${name}` } });
    if (id !== undefined) return json(route, document(id));
    return json(route, { documents: IDS.map(document), total_count: IDS.length });
  });
  return server;
}

/** Opens the collection of a database, without a page load: an open request goes on. */
async function openCollection(page: Page, database: string): Promise<Locator> {
  await page.goto(`/#/db/${database}/collections`);
  await page.getByTestId("collection-list").getByRole("button", { name: new RegExp(`^${COLLECTION} `) }).click();
  const detail = page.getByTestId("collection-detail");
  await expect(detail.getByText(`${database} doc-1`)).toBeVisible();
  return detail;
}

/** Ticks a document of the second database; returns a check that nothing touched its page since. */
async function openStock(page: Page, server: HeldServer): Promise<() => Promise<void>> {
  const detail = await openCollection(page, "stock");
  await detail.getByRole("checkbox", { name: "Select doc-2" }).check();
  const before = [...server.stock];
  return async () => {
    // Nothing announces a reload that must not come: two frames, and it would have been sent.
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    );
    expect(server.stock).toEqual(before);
    for (const id of IDS) await expect(detail.getByText(`stock ${id}`)).toBeVisible();
    await expect(detail.getByRole("checkbox", { name: "Select doc-2" })).toBeChecked();
  };
}

test.describe("A delete answered after another database was opened", () => {
  test.use({
    webMockState: {
      ...defaultWebMockState,
      databases: [
        { name: "orders", backend: "pebble", status: "open" },
        { name: "stock", backend: "pebble", status: "open" },
      ],
    },
  });

  test("a bulk delete stops, tells both numbers and leaves the other list alone", async ({ page }) => {
    const server = await holdDeletes(page);
    const orders = await openCollection(page, "orders");
    await orders.getByRole("checkbox", { name: "Select all rows" }).check();
    await orders.getByRole("button", { name: "Delete 3 selected" }).click();
    await page.getByTestId("document-bulk-delete-confirm-confirm").click();
    await expect.poll(() => server.deletes).toHaveLength(1);

    const expectUntouched = await openStock(page, server);
    server.release();

    await expect(
      page.getByText("Delete stopped because the server, database or collection changed: 1 deleted, 2 not deleted."),
    ).toBeVisible();
    await expectUntouched();
    expect(server.deletes).toEqual(["orders/invoices/doc-1"]);
  });

  test("the delete of one document leaves the other list alone", async ({ page }) => {
    const server = await holdDeletes(page);
    const orders = await openCollection(page, "orders");
    await orders.getByText("orders doc-1").click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByTestId("document-delete-confirm-confirm").click();
    await expect.poll(() => server.deletes).toHaveLength(1);

    const expectUntouched = await openStock(page, server);
    server.release();

    await expect(page.getByText("Document doc-1 deleted.")).toBeVisible();
    await expectUntouched();
    expect(server.deletes).toEqual(["orders/invoices/doc-1"]);
  });
});
