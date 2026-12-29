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
import type { Client } from "@qrdb/sdk";
import { sendOnConnection } from "./connection-batch.ts";

const A = "https://a.test";
const B = "https://b.test";

// The store is plain state: in Node, the rune hands its value back. The page
// is a browser tab: an origin and a storage, no desktop runtime.
const storage = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
};
Object.assign(globalThis, {
  $state: <T>(value: T): T => value,
  localStorage,
  window: { location: { origin: A }, localStorage },
});
const { connManagerStore, connectProfile, connectionMark, disconnectProfile, setActiveProfile } = await import(
  "../stores/connection-manager.svelte.ts"
);

test.describe.configure({ mode: "default" });

/** The one shared client of a browser tab: a connect points it at another server. */
function sharedClient(): { client: Client; sent: string[] } {
  let base = A;
  let up = true;
  const sent: string[] = [];
  const client = {
    connection: {
      isConnected: () => up,
      disconnect: () => Promise.resolve(void (up = false)),
      connect: (target: string) => {
        base = target;
        up = true;
        return Promise.resolve();
      },
    },
    seal: { status: () => Promise.resolve({ sealed: true, initialized: true }) },
    tenants: { delete: (id: string) => Promise.resolve(void sent.push(`${base} ${id}`)) },
  } as unknown as Client;
  return { client, sent };
}

const switchTo = async (client: Client, id: string): Promise<void> => {
  await connectProfile(client, id);
  await setActiveProfile(client, id);
};

/** Deletes three tenants; `between` runs while the first delete is in flight. */
async function deleteThree(client: Client, between: () => Promise<void>): ReturnType<typeof sendOnConnection<string>> {
  let first = true;
  return sendOnConnection(["one", "two", "three"], connectionMark, async (id) => {
    await client.tenants.delete(id);
    if (first) await between();
    first = false;
  });
}

test.beforeEach(async () => {
  const profile = (id: string, address: string) => ({
    id,
    name: id,
    type: "external" as const,
    external: { transport: "rest", address },
    createdAt: "2026-01-01T00:00:00Z",
  });
  connManagerStore.profiles = [profile("a", A), profile("b", B)] as typeof connManagerStore.profiles;
  connManagerStore.states = new Map();
  await switchTo(sharedClient().client, "a");
});

test("a batch whose connection stays sends every item and names the refused ones", async () => {
  const answer = await sendOnConnection(["one", "two", "three"], connectionMark, (id) =>
    id === "two" ? Promise.reject(new Error("refused")) : Promise.resolve(),
  );
  expect(answer).toEqual({ done: ["one", "three"], failed: ["two"], notSent: [], connectionChanged: false });
});

test("a switch of the server between two deletes sends nothing to the second server", async () => {
  const { client, sent } = sharedClient();
  const answer = await deleteThree(client, () => switchTo(client, "b"));
  expect(sent).toEqual([`${A} one`]);
  expect(answer).toEqual({ done: ["one"], failed: [], notSent: ["two", "three"], connectionChanged: true });
});

test("a switch away and back to the same server also stops the batch", async () => {
  const { client, sent } = sharedClient();
  const answer = await deleteThree(client, async () => {
    await switchTo(client, "b");
    await switchTo(client, "a");
  });
  expect(sent).toEqual([`${A} one`]);
  expect(answer.notSent).toEqual(["two", "three"]);
});

test("a disconnect stops the batch", async () => {
  const { client, sent } = sharedClient();
  const answer = await deleteThree(client, () => disconnectProfile(client, "a"));
  expect(sent).toEqual([`${A} one`]);
  expect(answer.notSent).toEqual(["two", "three"]);
});

test("a switch during the last delete leaves nothing unsent but is told", async () => {
  const { client } = sharedClient();
  const answer = await sendOnConnection(["one"], connectionMark, () => switchTo(client, "b"));
  expect(answer).toEqual({ done: ["one"], failed: [], notSent: [], connectionChanged: true });
});
