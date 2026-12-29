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
import type { WatchHandle } from "@qrdb/sdk";

// The store is plain state: in Node, the rune hands its value back.
Object.assign(globalThis, { $state: <T>(value: T): T => value });
const { addWatch, cancelAllWatches, cancelWatch, endWatch, watchStore } = await import("./watch.svelte.ts");

test.describe.configure({ mode: "default" });

/** A watch whose cancellations settle as `answers` say, in order; an empty answer confirms. */
function watchWith(key: string, ...answers: string[]): { id: number; sent: () => number } {
  let sent = 0;
  const handle = {
    cancel: () => {
      const reason = answers[sent++] ?? "";
      // The Wails runtime rejects with a string.
      return reason === "" ? Promise.resolve() : Promise.reject(reason);
    },
  } as unknown as WatchHandle;
  return { id: addWatch(handle, { database: "orders", key, isPrefix: false }), sent: () => sent };
}

const listed = (): { key: string; error: string | undefined }[] =>
  watchStore.watches.map(({ key, error }) => ({ key, error }));

test.beforeEach(() => {
  for (const { id } of [...watchStore.watches]) endWatch(id);
});

test("a watch whose cancellation fails stays with its error and can be cancelled again", async () => {
  const watch = watchWith("a", "connection lost");
  await expect(cancelWatch(watch.id)).rejects.toBe("connection lost");
  expect(listed()).toEqual([{ key: "a", error: "connection lost" }]);
  await cancelWatch(watch.id);
  expect(listed()).toEqual([]);
  expect(watch.sent()).toBe(2);
});

test("Cancel all keeps exactly the watches that failed, and cancels them again", async () => {
  const a = watchWith("a");
  const b = watchWith("b", "connection lost");
  await expect(cancelAllWatches()).rejects.toBe("connection lost");
  expect(listed()).toEqual([{ key: "b", error: "connection lost" }]);
  await cancelAllWatches();
  expect(listed()).toEqual([]);
  expect([a.sent(), b.sent()]).toEqual([1, 2]);
});

test("a watch leaves the list when the server says it has ended", async () => {
  const watch = watchWith("a", "connection lost", "watch 701 not found");
  await expect(cancelWatch(watch.id)).rejects.toBe("connection lost");
  await cancelWatch(watch.id);
  expect(listed()).toEqual([]);
});

test("a watch that is being cancelled is listed until the answer and is asked once", async () => {
  const watch = watchWith("a");
  const both = Promise.all([cancelWatch(watch.id), cancelAllWatches()]);
  expect(listed()).toHaveLength(1);
  await both;
  expect(listed()).toEqual([]);
  expect(watch.sent()).toBe(1);
});

test("an end that arrives during the user's cancellation is not reported as the server's", async () => {
  const watch = watchWith("a", "connection lost");
  const cancelled = cancelWatch(watch.id);
  expect(endWatch(watch.id)).toBe(false);
  await cancelled;
  expect(listed()).toEqual([]);
  expect(endWatch(watchWith("b").id)).toBe(true);
});
