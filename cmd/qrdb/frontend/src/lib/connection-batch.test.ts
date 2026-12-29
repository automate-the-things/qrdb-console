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

/**
 * The desktop client: the binding reaches the other server at once, but its
 * SetActive answers only after `answer`.
 */
function desktopClient(): { client: Client; sent: string[]; answer: () => void } {
  let base = A;
  let answer = (): void => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const sent: string[] = [];
  const client = {
    connectionManager: {
      setActive: (id: string) => {
        base = id === "a" ? A : B;
        return answered;
      },
    },
    tenants: { delete: (id: string) => Promise.resolve(void sent.push(`${base} ${id}`)) },
  } as unknown as Client;
  return { client, sent, answer };
}

const switchTo = async (client: Client, id: string): Promise<void> => {
  await connectProfile(client, id);
  await setActiveProfile(client, id);
};

/** Deletes three tenants; `between` runs while the first delete is in flight. */
async function deleteThree(client: Client, between: () => Promise<void>): ReturnType<typeof sendOnConnection<string>> {
  let first = true;
  return sendOnConnection(["one", "two", "three"], connectionMark(), connectionMark, async (id) => {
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
  const answer = await sendOnConnection(["one", "two", "three"], connectionMark(), connectionMark, (id) =>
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

test.describe("a batch confirmed while a switch is under way", () => {
  test.afterEach(() => void Reflect.deleteProperty(window, "go"));

  test("sends nothing in the desktop app, whose binding has switched already", async () => {
    const { client, sent, answer } = desktopClient();
    const loadedOn = connectionMark();
    Object.assign(window, { go: {} });
    const switched = setActiveProfile(client, "b");
    expect(connManagerStore.switching).toBe(true);
    const batch = await sendOnConnection(["one", "two"], loadedOn, connectionMark, (id) => client.tenants.delete(id));
    // A list asked for now can be the first server's: it is no list of the second.
    const loadedMeanwhile = connectionMark();
    answer();
    await switched;
    expect(connManagerStore.switching).toBe(false);
    const late = await sendOnConnection(["one"], loadedMeanwhile, connectionMark, (id) => client.tenants.delete(id));
    expect(sent).toEqual([]);
    expect(batch).toEqual({ done: [], failed: [], notSent: ["one", "two"], connectionChanged: true });
    expect(late.notSent).toEqual(["one"]);
  });

  test("sends nothing in the browser, whose client has switched already", async () => {
    const { client, sent } = sharedClient();
    const loadedOn = connectionMark();
    let answer = (): void => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const connect = client.connection.connect.bind(client.connection);
    client.connection.connect = async (target: string) => {
      await connect(target);
      await answered;
    };
    const switched = setActiveProfile(client, "b");
    await expect.poll(() => connManagerStore.switching).toBe(true);
    const batch = await sendOnConnection(["one", "two"], loadedOn, connectionMark, (id) => client.tenants.delete(id));
    const loadedMeanwhile = connectionMark();
    answer();
    await switched;
    expect(connManagerStore.switching).toBe(false);
    const late = await sendOnConnection(["one"], loadedMeanwhile, connectionMark, (id) => client.tenants.delete(id));
    expect(sent).toEqual([]);
    expect(batch.notSent).toEqual(["one", "two"]);
    expect(late.notSent).toEqual(["one"]);
  });

  test("a refused activation opens the page again", async () => {
    const { client } = desktopClient();
    client.connectionManager.setActive = () => Promise.reject(new Error("refused"));
    Object.assign(window, { go: {} });
    await expect(setActiveProfile(client, "b")).rejects.toThrow("refused");
    expect(connManagerStore.switching).toBe(false);
  });
});

test("a switch during the last delete leaves nothing unsent but is told", async () => {
  const { client } = sharedClient();
  const answer = await sendOnConnection(["one"], connectionMark(), connectionMark, () => switchTo(client, "b"));
  expect(answer).toEqual({ done: ["one"], failed: [], notSent: [], connectionChanged: true });
});
