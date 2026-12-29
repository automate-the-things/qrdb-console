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
const { addWatch, cancelAllWatches, cancelWatch, clearEvents, endWatch, eventsOf, pushEvents, watchesOf, watchStore } =
  await import("./watch.svelte.ts");

test.describe.configure({ mode: "default" });

/** A watch whose cancellations settle as `answers` say, in order; an empty answer confirms. */
function watchWith(key: string, ...answers: string[]): { id: number; sent: () => number } {
  return watchOn("first", key, ...answers);
}

/** The same for a watch started under another connection profile. */
function watchOn(profileId: string, key: string, ...answers: string[]): { id: number; sent: () => number } {
  let sent = 0;
  const handle = {
    cancel: () => {
      const reason = answers[sent++] ?? "";
      // The Wails runtime rejects with a string.
      return reason === "" ? Promise.resolve() : Promise.reject(reason);
    },
  } as unknown as WatchHandle;
  return { id: addWatch(handle, { profileId, database: "orders", key, isPrefix: false }), sent: () => sent };
}

const listed = (): { key: string; error: string | undefined }[] =>
  watchStore.watches.map(({ key, error }) => ({ key, error }));

test.beforeEach(() => {
  for (const { id } of [...watchStore.watches]) endWatch(id);
  watchStore.events = [];
});

test("a watch whose cancellation fails stays with its error and can be cancelled again", async () => {
  const watch = watchWith("a", "connection lost");
  await expect(cancelWatch(watch.id, "first")).rejects.toBe("connection lost");
  expect(listed()).toEqual([{ key: "a", error: "connection lost" }]);
  await cancelWatch(watch.id, "first");
  expect(listed()).toEqual([]);
  expect(watch.sent()).toBe(2);
});

test("Cancel all keeps exactly the watches that failed, and cancels them again", async () => {
  const a = watchWith("a");
  const b = watchWith("b", "connection lost");
  await expect(cancelAllWatches("first")).rejects.toBe("connection lost");
  expect(listed()).toEqual([{ key: "b", error: "connection lost" }]);
  await cancelAllWatches("first");
  expect(listed()).toEqual([]);
  expect([a.sent(), b.sent()]).toEqual([1, 2]);
});

test("a watch leaves the list when the server says it has ended", async () => {
  const watch = watchWith("a", "connection lost", "watch 701 not found");
  await expect(cancelWatch(watch.id, "first")).rejects.toBe("connection lost");
  await cancelWatch(watch.id, "first");
  expect(listed()).toEqual([]);
});

test("a watch that is being cancelled is listed until the answer and is asked once", async () => {
  const watch = watchWith("a");
  const both = Promise.all([cancelWatch(watch.id, "first"), cancelAllWatches("first")]);
  expect(listed()).toHaveLength(1);
  await both;
  expect(listed()).toEqual([]);
  expect(watch.sent()).toBe(1);
});

test("an end that arrives during the user's cancellation is not reported as the server's", async () => {
  const watch = watchWith("a", "connection lost");
  const cancelled = cancelWatch(watch.id, "first");
  expect(endWatch(watch.id)).toBe(false);
  await cancelled;
  expect(listed()).toEqual([]);
  expect(endWatch(watchWith("b").id)).toBe(true);
});

test("Cancel all on one server leaves another server's watch of the same database running", async () => {
  const first = watchOn("first", "a");
  const second = watchOn("second", "b");
  await cancelAllWatches("second");
  expect(listed()).toEqual([{ key: "a", error: undefined }]);
  expect([first.sent(), second.sent()]).toEqual([0, 1]);
});

test("a watch is not cancelled from another server", async () => {
  const first = watchOn("first", "a");
  await cancelWatch(first.id, "second");
  expect(first.sent()).toBe(0);
  await cancelWatch(first.id, "first");
  expect(first.sent()).toBe(1);
});

test("a server shows only its own watches and events, also after a switch and back", () => {
  const first = watchOn("first", "a");
  const second = watchOn("second", "b");
  pushEvents(first.id, [{ type: "PUT", key: "a" }], "first");
  pushEvents(second.id, [{ type: "PUT", key: "b" }], "second");
  const shown = (profileId: string): string[][] => [
    watchesOf(profileId).map((w) => w.key),
    eventsOf(profileId).map((e) => e.key),
  ];
  expect(shown("second")).toEqual([["b"], ["b"]]);
  expect(shown("first")).toEqual([["a"], ["a"]]);
});

test("Clear events on one server keeps another server's events", () => {
  pushEvents(watchOn("first", "a").id, [{ type: "PUT", key: "a" }], "first");
  pushEvents(watchOn("second", "b").id, [{ type: "PUT", key: "b" }], "second");
  clearEvents("second");
  expect(watchStore.events.map((e) => e.key)).toEqual(["a"]);
});

test("a busy server does not push another server's events out of the buffer", () => {
  pushEvents(watchOn("first", "a").id, [{ type: "PUT", key: "a" }], "first");
  const busy = Array.from({ length: watchStore.maxEvents + 2 }, (_, i) => ({ type: "PUT", key: `b${i}` }));
  pushEvents(watchOn("second", "b").id, busy, "second");
  const keys = watchStore.events.map((e) => e.key);
  expect(keys).toHaveLength(watchStore.maxEvents + 1);
  expect(keys.slice(0, 2)).toEqual(["a", "b2"]);
});
