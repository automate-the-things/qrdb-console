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
import type { DatabaseInfo } from "@qrdb/sdk";

// The store is plain state: in Node, the rune hands its value back.
Object.assign(globalThis, { $state: <T>(value: T): T => value });
const {
  clearDatabases,
  databaseStore,
  keepDatabases,
  removeDatabase,
  selectDatabase,
  setDatabases,
  setReplicas,
  updateDatabase,
} = await import("./database.svelte.ts");

test.describe.configure({ mode: "default" });

const orders: DatabaseInfo = { name: "orders", backend: "pebble", status: "open" };
const stock: DatabaseInfo = { name: "stock", backend: "pebble", status: "open" };
const names = (list: readonly DatabaseInfo[] | undefined): string[] => (list ?? []).map((d) => d.name);

test.beforeEach(() => {
  clearDatabases();
  for (const server of ["first", "second"]) keepDatabases(server, [orders, stock]);
  setDatabases([orders, stock], "second");
});

test("a database dropped on a server that is not active leaves only that server's kept list", () => {
  selectDatabase(orders);
  removeDatabase("orders", "first");
  expect(names(databaseStore.kept.get("first"))).toEqual(["stock"]);
  expect(names(databaseStore.kept.get("second"))).toEqual(["orders", "stock"]);
  expect(names(databaseStore.databases)).toEqual(["orders", "stock"]);
  expect(databaseStore.selectedDatabase?.name).toBe("orders");
});

test("a database dropped on the active server leaves its list, its kept list and the selection", () => {
  selectDatabase(orders);
  removeDatabase("orders", "second");
  expect(names(databaseStore.databases)).toEqual(["stock"]);
  expect(names(databaseStore.kept.get("second"))).toEqual(["stock"]);
  expect(names(databaseStore.kept.get("first"))).toEqual(["orders", "stock"]);
  expect(databaseStore.selectedDatabase).toBeNull();
});

test("a scale answer changes the replicas and keeps a protocol enabled meanwhile", () => {
  const scaled: DatabaseInfo = { ...orders, replicas: 1, protocol: { mysql: false, postgresql: false } };
  setDatabases([scaled, stock], "second");
  selectDatabase(scaled);
  // MySQL is enabled while the scale request is pending.
  updateDatabase({ ...scaled, protocol: { mysql: true, postgresql: false } });
  setReplicas("orders", 3);
  const expected = { ...scaled, replicas: 3, protocol: { mysql: true, postgresql: false } };
  expect(databaseStore.databases).toEqual([expected, stock]);
  expect(databaseStore.selectedDatabase).toEqual(expected);
});

test("a kept list outlives the active list", () => {
  clearDatabases();
  expect(names(databaseStore.kept.get("first"))).toEqual(["orders", "stock"]);
});
