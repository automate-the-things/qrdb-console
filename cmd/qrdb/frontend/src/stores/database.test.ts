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
  listBelongsTo,
  readDatabases,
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

test("a scale answered after a switch leaves the other server's database of the same name alone", () => {
  setDatabases([{ ...orders, replicas: 1 }, stock], "second");
  // What the database page does with an answer, by the profile it was asked under.
  const answered = (profileId: string): void => {
    if (listBelongsTo(profileId)) setReplicas("orders", 3);
  };
  answered("first");
  expect(databaseStore.databases[0]?.replicas).toBe(1);
  answered("second");
  expect(databaseStore.databases[0]?.replicas).toBe(3);
});

test("a kept list outlives the active list", () => {
  clearDatabases();
  expect(names(databaseStore.kept.get("first"))).toEqual(["orders", "stock"]);
});

/** Answers each list request by hand, in the order the requests were sent. */
function heldReads(): { read: () => Promise<DatabaseInfo[]>; answers: ((list: DatabaseInfo[]) => void)[] } {
  const answers: ((list: DatabaseInfo[]) => void)[] = [];
  return { answers, read: () => new Promise((resolve) => answers.push(resolve)) };
}

/** Lets the code that waits for an answer run. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

test("a list asked for before a drop is read again", async () => {
  const { read, answers } = heldReads();
  const list = readDatabases("second", read, () => 0);
  removeDatabase("orders", "second");
  answers[0]?.([orders, stock]);
  await settle();
  expect(answers).toHaveLength(2);
  answers[1]?.([stock]);
  expect(names((await list) ?? [])).toEqual(["stock"]);
});

test("a drop during the second read makes that answer invalid as well", async () => {
  const { read, answers } = heldReads();
  const list = readDatabases("second", read, () => 0);
  removeDatabase("orders", "second");
  answers[0]?.([orders, stock]);
  await settle();
  expect(answers).toHaveLength(2);
  removeDatabase("stock", "second");
  answers[1]?.([stock]);
  await settle();
  expect(answers).toHaveLength(3);
  answers[2]?.([]);
  expect(await list).toEqual([]);
});

test("a drop on another server leaves an open list answer valid", async () => {
  const { read, answers } = heldReads();
  const list = readDatabases("second", read, () => 0);
  removeDatabase("orders", "first");
  answers[0]?.([orders, stock]);
  expect(names((await list) ?? [])).toEqual(["orders", "stock"]);
  expect(answers).toHaveLength(1);
});

test("a drop during a switch asks the next server nothing", async () => {
  const { read, answers } = heldReads();
  let mark = 1;
  const list = readDatabases("second", read, () => mark);
  removeDatabase("orders", "second");
  // The client is being pointed at another server; "second" is still the active profile.
  mark = 2;
  answers[0]?.([orders, stock]);
  expect(await list).toBeNull();
  expect(answers).toHaveLength(1);
});

test("a list request that failed on a server the client has left is not retried on the next one", async () => {
  let mark = 1;
  let requests = 0;
  const list = readDatabases(
    "second",
    () => {
      requests++;
      mark = 2;
      return Promise.reject(new Error("service unavailable"));
    },
    () => mark,
  );
  expect(await list).toBeNull();
  expect(requests).toBe(1);
});

test("a refused list request on the same connection is told", async () => {
  await expect(readDatabases("second", () => Promise.reject(new Error("refused")), () => 1)).rejects.toThrow("refused");
});
