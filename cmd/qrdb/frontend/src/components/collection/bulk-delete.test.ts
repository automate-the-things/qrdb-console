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

import { test, expect } from "@playwright/test";
import { bulkDeleteMessage, deleteDocument, deleteDocuments } from "./bulk-delete.ts";
import type { CollectionPlace } from "./bulk-delete.ts";

const ORDERS: CollectionPlace = { database: "orders", collection: "invoices" };

/** Deletes three documents of orders/invoices; `between` runs while the first delete is in flight. */
async function deleteThree(between: (page: { mark: number; shown: CollectionPlace | null }) => void) {
  const page = { mark: 4, shown: ORDERS as CollectionPlace | null };
  const sent: string[] = [];
  const client = {
    deleteDocument: async (database: string, collection: string, id: string) => {
      sent.push(`${database}/${collection}/${id}`);
      if (sent.length === 1) between(page);
      await Promise.resolve();
    },
  };
  const answer = await deleteDocuments(
    client as unknown as Parameters<typeof deleteDocuments>[0],
    ["1", "2", "3"],
    { ...ORDERS, loadedOn: 4 },
    () => page.shown,
    () => page.mark,
  );
  return { sent, answer };
}

test("every document is deleted while the page stays", async () => {
  const { sent, answer } = await deleteThree(() => undefined);
  expect(sent).toEqual(["orders/invoices/1", "orders/invoices/2", "orders/invoices/3"]);
  expect(answer.connectionChanged).toBe(false);
  expect(bulkDeleteMessage(answer)).toEqual({ level: "success", text: "Deleted 3 documents." });
});

const changes: Array<[string, Parameters<typeof deleteThree>[0]]> = [
  ["the server", (page) => (page.mark = 5)],
  ["the database", (page) => (page.shown = { ...ORDERS, database: "stock" })],
  ["the collection", (page) => (page.shown = { ...ORDERS, collection: "drafts" })],
  ["the page, which is closed,", (page) => (page.shown = null)],
];
for (const [what, change] of changes) {
  test(`a change of ${what} between two deletes stops the rest and says so`, async () => {
    const { sent, answer } = await deleteThree(change);
    expect(sent).toEqual(["orders/invoices/1"]);
    expect(answer.notSent).toEqual(["2", "3"]);
    expect(answer.connectionChanged).toBe(true);
    expect(bulkDeleteMessage(answer)).toEqual({
      level: "warning",
      text: "Delete stopped because the server, database or collection changed: 1 deleted, 2 not deleted.",
    });
  });
}

/** Deletes one document of orders/invoices; `before` and `during` run around the send. */
async function deleteOne(
  before: (page: { mark: number; shown: CollectionPlace | null }) => void,
  during: typeof before = () => undefined,
) {
  const page = { mark: 4, shown: ORDERS as CollectionPlace | null };
  const sent: string[] = [];
  const client = {
    deleteDocument: async (database: string, collection: string, id: string) => {
      sent.push(`${database}/${collection}/${id}`);
      during(page);
      await Promise.resolve();
    },
  };
  before(page);
  const answer = await deleteDocument(
    client as unknown as Parameters<typeof deleteDocument>[0],
    "1",
    { ...ORDERS, loadedOn: 4 },
    () => page.shown,
    () => page.mark,
  );
  return { sent, answer };
}

test("one document is deleted where it was loaded", async () => {
  const { sent, answer } = await deleteOne(() => undefined);
  expect(sent).toEqual(["orders/invoices/1"]);
  expect(answer).toEqual({ sent: true, connectionChanged: false });
});

for (const [what, change] of changes) {
  test(`a change of ${what} before one delete is confirmed sends nothing`, async () => {
    const { sent, answer } = await deleteOne(change);
    expect(sent).toEqual([]);
    expect(answer).toEqual({ sent: false, connectionChanged: true });
  });

  test(`a change of ${what} while one delete is open is told`, async () => {
    const { sent, answer } = await deleteOne(() => undefined, change);
    expect(sent).toEqual(["orders/invoices/1"]);
    expect(answer).toEqual({ sent: true, connectionChanged: true });
  });
}

test("a refused delete of one document keeps the server's error", async () => {
  const client = { deleteDocument: () => Promise.reject(new Error("read only")) };
  const one = deleteDocument(client, "1", { ...ORDERS, loadedOn: 4 }, () => ORDERS, () => 4);
  await expect(one).rejects.toThrow("read only");
});

test("a refused delete is counted", () => {
  const answer = { done: ["1"], failed: ["2"], notSent: [], connectionChanged: false };
  expect(bulkDeleteMessage(answer).text).toBe("Deleted 1, failed 1.");
});
