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
import type { Client, WatchHandle } from "@qrdb/sdk";
import type { ConnectionProfile } from "./connection-manager.svelte.ts";

// The stores are plain state: in Node, the rune hands its value back.
const stored = new Map<string, string>();
Object.assign(globalThis, {
  $state: <T>(value: T): T => value,
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  },
});
const { connManagerStore, deleteProfile } = await import("./connection-manager.svelte.ts");
const { addWatch, eventsOf, pushEvents, watchesOf } = await import("./watch.svelte.ts");

test.describe.configure({ mode: "default" });

const NO_CLIENT = {} as Client;
const PUT = [{ type: "PUT", key: "a" }];

/** Starts a watch under a profile; `cancelled` counts the cancellations sent. */
function watchOn(profileId: string): { id: number; cancelled: () => number } {
  let cancelled = 0;
  const handle = { cancel: async () => void cancelled++ } as unknown as WatchHandle;
  const id = addWatch(handle, { profileId, database: "orders", key: "a", isPrefix: false });
  return { id, cancelled: () => cancelled };
}

/** Saves the named profiles; each test uses its own names, as the ids are never used twice. */
function saveProfiles(...ids: string[]): void {
  connManagerStore.profiles = ids.map(
    (id): ConnectionProfile => ({ id, name: id, type: "external", createdAt: "2026-01-01T00:00:00Z" }),
  );
}

test("a deleted profile takes its watches and their events with it, and no other profile's", async () => {
  saveProfiles("gone", "kept");
  const gone = watchOn("gone");
  const kept = watchOn("kept");
  pushEvents(gone.id, PUT, "gone");
  pushEvents(kept.id, PUT, "kept");
  await deleteProfile(NO_CLIENT, "gone");
  expect(eventsOf("gone")).toEqual([]);
  expect(eventsOf("kept")).toHaveLength(1);
  await expect.poll(() => watchesOf("gone")).toEqual([]);
  expect([gone.cancelled(), kept.cancelled()]).toEqual([1, 0]);
});

test("an event that arrives after its profile was deleted is not kept", async () => {
  saveProfiles("late");
  const watch = watchOn("late");
  await deleteProfile(NO_CLIENT, "late");
  pushEvents(watch.id, PUT, "late");
  expect(eventsOf("late")).toEqual([]);
});

test("a watch that starts after its profile was deleted is cancelled and keeps nothing", async () => {
  saveProfiles("slow");
  await deleteProfile(NO_CLIENT, "slow");
  const watch = watchOn("slow");
  pushEvents(watch.id, PUT, "slow");
  expect(watch.cancelled()).toBe(1);
  expect(eventsOf("slow")).toEqual([]);
  await expect.poll(() => watchesOf("slow")).toEqual([]);
});

test("a profile that could not be deleted keeps its watches and events", async () => {
  connManagerStore.profiles = [
    { id: "own", name: "own", type: "external", builtin: true, createdAt: "2026-01-01T00:00:00Z" },
  ];
  const watch = watchOn("own");
  pushEvents(watch.id, PUT, "own");
  await expect(deleteProfile(NO_CLIENT, "own")).rejects.toThrow("cannot be deleted");
  expect(eventsOf("own")).toHaveLength(1);
  expect(watch.cancelled()).toBe(0);
});
