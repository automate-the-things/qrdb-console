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
 * The web mode's shared REST client and the profile the store calls active
 * always name one server. The real store runs here, compiled by Vite, against
 * a client that records which server it points at.
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "@playwright/test";
import { TransportError, type Client } from "@qrdb/sdk";
import { createServer, type ViteDevServer } from "vite";
import type * as Store from "./connection-manager.svelte.ts";

const FRONTEND = fileURLToPath(new URL("../..", import.meta.url));
const ORIGIN = "http://this-server.test";
const SECOND = "https://second-server.test:9443";
const PROFILES_KEY = "qrdb:profiles:v1";
const ACTIVE_KEY = "qrdb:active-profile:v1";

/** What a server answers: its seal status, an HTTP error for it, or nothing. */
interface FakeServer {
  sealed: boolean;
  initialized: boolean;
  down?: boolean;
  statusError?: number;
}

/** A client that points at one of the servers, as the SDK's REST client does. */
class FakeClient {
  base = "";
  connected = false;
  /** Every connect, in order. */
  connects: string[] = [];
  /** Runs before each seal status read, with the server it goes to. */
  onStatus: (base: string) => void | Promise<void> = () => undefined;

  constructor(readonly servers: Record<string, FakeServer>) {}

  private server(): FakeServer {
    const server = this.servers[this.base];
    if (server === undefined || server.down === true) throw new TransportError("fetch", 0);
    return server;
  }

  connection = {
    isConnected: (): boolean => this.connected,
    connect: async (address: string): Promise<void> => {
      this.base = address;
      this.connects.push(address);
      await Promise.resolve();
      this.server();
      this.connected = true;
    },
    disconnect: async (): Promise<void> => {
      this.connected = false;
    },
  };

  seal = {
    status: async (): Promise<{ sealed: boolean; initialized: boolean }> => {
      await this.onStatus(this.base);
      const server = this.server();
      if (server.statusError !== undefined) throw new TransportError("sealStatus", server.statusError);
      return { sealed: server.sealed, initialized: server.initialized };
    },
  };

  admin = {
    getTopology: async (): Promise<unknown> => {
      this.server();
      return { shards: [{ nodes: { "1": "node-1" } }] };
    },
    health: async (): Promise<unknown> => {
      if (this.server().sealed) throw new TransportError("health", 503);
      return { status: "ok" };
    },
  };

  database = {
    list: async (): Promise<unknown> => {
      if (this.server().sealed) throw new TransportError("listDatabases", 503);
      return [];
    },
  };

  /**
   * The client as the store takes it. The admin-view probes read many more
   * routes; here every route not named above is allowed.
   */
  asClient(): Client {
    const allowing = (known: object): object =>
      new Proxy(known, { get: (o, key) => Reflect.get(o, key) ?? (async (): Promise<unknown[]> => []) });
    return new Proxy(this, {
      get: (o, key) => {
        const known: unknown = Reflect.get(o, key);
        return key === "connection" || key === "seal" ? known : allowing((known ?? {}) as object);
      },
    }) as unknown as Client;
  }
}

let vite: ViteDevServer;
let saved: Map<string, string>;

/** Saves This Server and the second one, with the given one active. */
function saveProfiles(activeId: string): void {
  const profile = (id: string, address: string): unknown => ({
    id,
    name: id,
    type: "external",
    external: { transport: "rest", address },
    builtin: id === "self",
    createdAt: "2026-01-01T00:00:00Z",
  });
  saved.set(PROFILES_KEY, JSON.stringify([profile("self", ORIGIN), profile("second", SECOND)]));
  saved.set(ACTIVE_KEY, activeId);
}

/** A fresh copy of the store, as a page load makes one. */
async function loadStore(): Promise<typeof Store> {
  vite.moduleGraph.invalidateAll();
  return (await vite.ssrLoadModule("/src/stores/connection-manager.svelte.ts")) as typeof Store;
}

/** A page that works with This Server while second answers as given. */
async function openPage(second: FakeServer): Promise<{ store: typeof Store; client: FakeClient }> {
  const store = await loadStore();
  const client = new FakeClient({ [ORIGIN]: { sealed: false, initialized: true }, [SECOND]: second });
  await store.connectWebStartupServer(client.asClient(), ORIGIN);
  await store.loadProfiles(client.asClient());
  assert.equal(store.connManagerStore.activeProfileId, "self");
  return { store, client };
}

function statusOf(store: typeof Store, id: string): string | undefined {
  return store.connManagerStore.states.get(id)?.status;
}

test.beforeAll(async () => {
  Object.assign(globalThis, {
    window: { location: { origin: ORIGIN } },
    localStorage: {
      getItem: (key: string): string | null => saved.get(key) ?? null,
      setItem: (key: string, value: string): void => void saved.set(key, value),
      removeItem: (key: string): void => void saved.delete(key),
    },
  });
  vite = await createServer({
    root: FRONTEND,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
});

test.afterAll(async () => {
  await vite.close();
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "localStorage");
});

test.beforeEach(() => {
  saved = new Map();
  saveProfiles("self");
});

for (const [name, second, status] of [
  ["uninitialized", { sealed: true, initialized: false }, "needs-init"],
  ["unreachable", { sealed: false, initialized: true, down: true }, "error"],
] as const) {
  test(`a switch to an ${name} server leaves the active server connected`, async () => {
    const { store, client } = await openPage(second);
    const state = await store.connectAndActivate(client.asClient(), "second");

    assert.equal(state.status, status);
    assert.equal(statusOf(store, "second"), status);
    assert.equal(store.connManagerStore.activeProfileId, "self");
    assert.equal(client.base, ORIGIN);
    assert.equal(client.connected, true);
    assert.equal(statusOf(store, "self"), "connected");
  });

  test(`a server found ${name} by its activation gives the client back`, async () => {
    const answers: FakeServer = { sealed: false, initialized: true };
    const { store, client } = await openPage(answers);
    await store.connectProfile(client.asClient(), "second");
    assert.equal(client.base, SECOND);
    Object.assign(answers, second);
    await store.setActiveProfile(client.asClient(), "second");

    assert.equal(store.connManagerStore.activeProfileId, "self");
    assert.equal(client.base, ORIGIN);
    assert.equal(statusOf(store, "self"), "connected");
    assert.equal(statusOf(store, "second"), status);
  });
}

test("a refused switch reads the state of the server it returns to again", async () => {
  const { store, client } = await openPage({ sealed: true, initialized: false });
  client.servers[ORIGIN]!.sealed = true;
  await store.connectAndActivate(client.asClient(), "second");
  assert.equal(statusOf(store, "self"), "sealed");
});

test("a profile deleted between its connect and its activation gives the client back", async () => {
  const { store, client } = await openPage({ sealed: false, initialized: true });
  await store.connectProfile(client.asClient(), "second");
  await store.deleteProfile(client.asClient(), "second");
  await store.setActiveProfile(client.asClient(), "second");

  assert.equal(client.base, ORIGIN);
  assert.equal(statusOf(store, "self"), "connected");
  assert.equal(statusOf(store, "second"), undefined);
});

test("a server the user disconnected during a refused switch stays disconnected", async () => {
  const { store, client } = await openPage({ sealed: true, initialized: false });
  client.onStatus = async (base) => {
    if (base === SECOND) await store.disconnectProfile(client.asClient(), "self");
  };
  await store.connectAndActivate(client.asClient(), "second");
  assert.equal(statusOf(store, "self"), "disconnected");
});

/** Deletes the second server from the saved profiles, as another tab does. */
function deleteSecondElsewhere(): void {
  const profiles = JSON.parse(saved.get(PROFILES_KEY) ?? "[]") as Array<{ id: string }>;
  saved.set(PROFILES_KEY, JSON.stringify(profiles.filter((p) => p.id !== "second")));
  saved.set(ACTIVE_KEY, "");
}

/** A client whose start-up connected it to the saved second server. */
async function startOnSecond(second: FakeServer): Promise<{ store: typeof Store; client: FakeClient }> {
  saveProfiles("second");
  const store = await loadStore();
  const client = new FakeClient({ [ORIGIN]: { sealed: false, initialized: true }, [SECOND]: second });
  const server = store.webStartupServer();
  assert.deepEqual(server, { profileId: "second", target: SECOND });
  await store.connectWebStartupServer(client.asClient(), server.target).catch(() => undefined);
  return { store, client };
}

test("a server deleted elsewhere during the start-up does not keep the client", async () => {
  const { store, client } = await startOnSecond({ sealed: false, initialized: true });
  deleteSecondElsewhere();
  await store.loadProfiles(client.asClient(), "second");

  assert.equal(store.connManagerStore.activeProfileId, "self");
  assert.equal(client.base, ORIGIN);
  assert.equal(statusOf(store, "self"), "connected");
});

test("a start-up connects once to a server that is still saved", async () => {
  const { store, client } = await startOnSecond({ sealed: false, initialized: true });
  await store.loadProfiles(client.asClient(), "second");
  assert.equal(store.connManagerStore.activeProfileId, "second");
  assert.deepEqual(client.connects, [SECOND]);
});

test("an unreachable server at the start-up is reported and tried again", async () => {
  const second: FakeServer = { sealed: false, initialized: true, down: true };
  const { store, client } = await startOnSecond(second);
  await assert.rejects(store.connectWebStartupServer(client.asClient(), SECOND));
  await store.loadProfiles(client.asClient(), "second");
  assert.equal(statusOf(store, "second"), "error");
  second.down = false;
  await store.connectAndActivate(client.asClient(), "second");
  assert.equal(statusOf(store, "second"), "connected");
});

test("an unsealed active server is marked connected with its topology", async () => {
  const { store, client } = await openPage({ sealed: true, initialized: true });
  await store.connectAndActivate(client.asClient(), "second");
  await store.refreshUnsealedProfile(client.asClient(), "second");
  assert.equal(statusOf(store, "second"), "sealed", "still sealed");

  client.servers[SECOND]!.sealed = false;
  await store.refreshUnsealedProfile(client.asClient(), "second");
  assert.equal(statusOf(store, "second"), "connected");
  assert.equal(store.connManagerStore.activeServerMode, "raft");
});

test("an unsealed server is marked connected for a user refused its seal status", async () => {
  const { store, client } = await openPage({ sealed: true, initialized: true });
  await store.connectAndActivate(client.asClient(), "second");
  Object.assign(client.servers[SECOND]!, { sealed: false, statusError: 403 });
  await store.refreshUnsealedProfile(client.asClient(), "second");
  assert.equal(statusOf(store, "second"), "connected");
});

test("a late unseal report does not touch the server opened meanwhile", async () => {
  const { store, client } = await openPage({ sealed: true, initialized: true });
  await store.connectAndActivate(client.asClient(), "second");
  client.servers[SECOND]!.sealed = false;
  const switched = store.connectAndActivate(client.asClient(), "self");
  await Promise.all([switched, store.refreshUnsealedProfile(client.asClient(), "second")]);
  await store.refreshUnsealedProfile(client.asClient(), "second");

  assert.equal(store.connManagerStore.activeProfileId, "self");
  assert.equal(client.base, ORIGIN);
  assert.equal(statusOf(store, "self"), "connected");
  assert.equal(statusOf(store, "second"), "disconnected");
});

test("an active server disconnected during the unseal refresh stays disconnected", async () => {
  const { store, client } = await openPage({ sealed: true, initialized: true });
  await store.connectAndActivate(client.asClient(), "second");
  client.servers[SECOND]!.sealed = false;
  client.onStatus = () => store.disconnectProfile(client.asClient(), "second");
  await store.refreshUnsealedProfile(client.asClient(), "second");
  assert.equal(statusOf(store, "second"), "disconnected");
});

test("refused status reads mean unsealed only twice in a row on a serving server", async () => {
  const { store, client } = await openPage({ sealed: false, initialized: true });
  const server = client.servers[ORIGIN]!;
  const reads = store.followRefusedStatusReads(client.asClient());

  server.sealed = true;
  assert.deepEqual([await reads.refused(), await reads.refused()], [false, false]);
  server.sealed = false;
  assert.equal(await reads.refused(), false);
  reads.answered();
  assert.equal(await reads.refused(), false, "a refusal that passed counts no more");
  assert.equal(await reads.refused(), true);

  server.down = true;
  assert.equal(await reads.refused(), false);
});

test("a switch to a usable server does not return to the one before", async () => {
  const { store, client } = await openPage({ sealed: true, initialized: true });
  const state = await store.connectAndActivate(client.asClient(), "second");
  assert.equal(state.status, "sealed");
  assert.equal(store.connManagerStore.activeProfileId, "second");
  assert.equal(client.base, SECOND);
  assert.equal(statusOf(store, "self"), "disconnected");
  assert.equal(saved.get(ACTIVE_KEY), "second");
});
