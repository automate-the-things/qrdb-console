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
 * Web mode: a Raft server stays known as one when its topology read is
 * refused or fails (connection-manager.detectWebServerMode). A caller refused
 * the topology still gets the cluster pages its role allows.
 */

import type { Page } from "@playwright/test";
import { webTest as test, expect, defaultWebMockState, threeNodeTopology } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 10_000;

const TOPOLOGY = "**/admin/topology";
const PEERS = "**/peers";
const REPORT = "**/v1/rebalance/report";

/** GET /v1/rebalance/report as a three-node server answers it. */
const rebalanceReport = {
  nodes: [1, 2, 3].map((n) => ({
    node_id: `node-${n}`,
    address: `127.0.0.1:6300${n}`,
    shard_count: 1,
    total_keys: 10,
    total_bytes: 1024,
    leader_count: n === 1 ? 1 : 0,
  })),
  imbalance_score: 0,
  hotspots: [],
};

/** GET /peers as a three-node server answers it. */
const peers = {
  shards: [
    {
      shard_id: 1,
      leader_id: 1,
      peers: [1, 2, 3].map((n) => ({ replica_id: n, address: `127.0.0.1:6300${n}`, is_leader: n === 1 })),
    },
  ],
};

async function answer(page: Page, pattern: string, status: number, body: unknown): Promise<void> {
  await page.route(pattern, (route) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }),
  );
}

/** The mode and node count saved for the server with this profile id. */
function recordedMode(page: Page, id = "self"): Promise<unknown> {
  return page.evaluate((profileId) => {
    const raw = localStorage.getItem(`qrdb:server-mode:v1:${profileId}`);
    const record = JSON.parse(raw ?? "{}") as { serverMode?: string; clusterNodeCount?: number };
    return { mode: record.serverMode, nodes: record.clusterNodeCount };
  }, id);
}

const refuse = (page: Page, pattern: string): Promise<void> => answer(page, pattern, 403, { error: "forbidden" });

/** Holds the peers answer, one that shows a cluster, until the returned function is called. */
async function holdPeers(page: Page): Promise<() => void> {
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(PEERS, async (route) => {
    await held;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(peers) });
  });
  return () => release();
}

test.describe("Web mode - cluster pages of a caller refused the topology", () => {
  test("offers Rebalance, and not Topology, to a role that may only rebalance", async ({ page }) => {
    await refuse(page, TOPOLOGY);
    await refuse(page, PEERS);
    await answer(page, REPORT, 200, rebalanceReport);
    await page.goto("/");

    const cluster = page.locator("aside").getByRole("group", { name: "Cluster", exact: true });
    await expect(cluster.getByRole("button", { name: "Rebalance", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(cluster.getByRole("button", { name: "Topology", exact: true })).toHaveCount(0);
    await expect(cluster.getByRole("button", { name: "Cluster", exact: true })).toHaveCount(0);
  });

  test("offers no Cluster group when every cluster read is refused", async ({ page }) => {
    await refuse(page, TOPOLOGY);
    await refuse(page, PEERS);
    await refuse(page, REPORT);
    await page.goto("/");

    // The other admin groups appear once the probes have settled.
    const aside = page.locator("aside");
    await expect(aside.getByRole("group", { name: "Access", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(aside.getByRole("group", { name: "Cluster", exact: true })).toHaveCount(0);
  });
});

test.describe("Web mode - a known Raft server whose next topology read fails", () => {
  test.use({ webMockState: { ...defaultWebMockState, topology: threeNodeTopology } });

  /** Loads the page twice: the topology answers first, then fails with status. */
  async function reloadWithTopologyError(page: Page, status: number): Promise<void> {
    const aside = page.locator("aside");
    await page.goto("/");
    await expect(aside.getByRole("group", { name: "Cluster", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect.poll(() => recordedMode(page), { timeout: LOAD_TIMEOUT }).toEqual({ mode: "raft", nodes: 3 });

    await answer(page, TOPOLOGY, status, { error: "topology not available" });
    // The refused audit log leaves the rail once the probes have settled,
    // which is after the topology result was applied.
    await refuse(page, "**/v1/audit/events**");
    await page.reload();
    await expect(aside.getByRole("button", { name: "Backups", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(aside.getByRole("button", { name: "Audit Log", exact: true })).toHaveCount(0, { timeout: LOAD_TIMEOUT });
  }

  test("keeps the Cluster group and the node count on a 503", async ({ page }) => {
    await reloadWithTopologyError(page, 503);

    await expect(page.locator("aside").getByRole("group", { name: "Cluster", exact: true })).toBeVisible();
    expect(await recordedMode(page)).toEqual({ mode: "raft", nodes: 3 });
  });

  for (const status of [404, 501]) {
    test(`drops the Cluster group on a ${status}: the server has no topology`, async ({ page }) => {
      await reloadWithTopologyError(page, status);

      await expect(page.locator("aside").getByRole("group", { name: "Cluster", exact: true })).toHaveCount(0);
    });
  }
});

test.describe("Web mode - a late cluster answer after a server switch", () => {
  const SECOND = "https://second-server.test:9443";

  /** A standalone server at another origin: healthy, open, no topology. */
  async function mockStandaloneSecond(page: Page): Promise<void> {
    await page.route(`${SECOND}/**`, async (route) => {
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
      };
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      const path = new URL(route.request().url()).pathname;
      if (path === "/admin/topology" || path === "/peers" || path === "/v1/rebalance/report") {
        await route.fulfill({ status: 404, headers, contentType: "application/json", body: '{"error":"not found"}' });
        return;
      }
      const body = { status: "ok", sealed: false, initialized: true, databases: [] };
      await route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify(body) });
    });
  }

  /** Saves the built-in server, active, and the second one. */
  async function saveProfiles(page: Page, origin: string): Promise<void> {
    const profile = (id: string, name: string, address: string): object => ({
      id,
      name,
      type: "external",
      external: { transport: "rest", address },
      builtin: id === "self",
      createdAt: "2026-01-01T00:00:00Z",
    });
    await page.addInitScript((value) => {
      localStorage.setItem("qrdb:profiles:v1", value);
      localStorage.setItem("qrdb:active-profile:v1", "self");
    }, JSON.stringify([profile("self", "This Server", origin), profile("second", "Second", SECOND)]));
  }

  test("changes only the server that was asked", async ({ page, baseURL }) => {
    await saveProfiles(page, new URL(baseURL ?? "").origin);
    await refuse(page, TOPOLOGY);
    await refuse(page, REPORT);
    await mockStandaloneSecond(page);
    // This Server holds its peers answer until the user is on Second.
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.origin !== SECOND && url.pathname === "/peers",
      async (route) => {
        await held;
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(peers) });
      },
    );
    await page.goto("/");
    await expect.poll(() => recordedMode(page), { timeout: LOAD_TIMEOUT }).toEqual({ mode: "standalone", nodes: 0 });

    const aside = page.locator("aside");
    await aside.getByText("Second", { exact: true }).first().click();
    await expect
      .poll(() => recordedMode(page, "second"), { timeout: LOAD_TIMEOUT })
      .toEqual({ mode: "standalone", nodes: 0 });

    release();
    await expect.poll(() => recordedMode(page), { timeout: LOAD_TIMEOUT }).toEqual({ mode: "raft", nodes: 0 });
    expect(await recordedMode(page, "second")).toEqual({ mode: "standalone", nodes: 0 });
    await expect(aside.getByRole("group", { name: "Cluster", exact: true })).toHaveCount(0);

    // The database wizard offers the Raft backend on a cluster only.
    await aside.getByRole("button", { name: "New Database" }).last().click();
    const wizard = page.getByRole("region", { name: "Create database step" });
    await wizard.getByRole("textbox", { name: "Database Name" }).fill("orders");
    await wizard.getByRole("button", { name: "Next" }).click();
    await expect(wizard.getByText("Pebble", { exact: true })).toBeVisible();
    await expect(wizard.getByText("Raft", { exact: true })).toHaveCount(0);
  });
});

test.describe("Web mode - a late cluster answer while the page is in use", () => {
  /** Loads the page with only the peers answer outstanding, and returns its release. */
  async function openWithPeersHeld(page: Page): Promise<() => void> {
    await refuse(page, TOPOLOGY);
    await refuse(page, REPORT);
    const release = await holdPeers(page);
    await page.goto("/");
    await expect.poll(() => recordedMode(page), { timeout: LOAD_TIMEOUT }).toEqual({ mode: "standalone", nodes: 0 });
    return release;
  }

  test("keeps the open database wizard's name and step, and then offers Raft", async ({ page }) => {
    const release = await openWithPeersHeld(page);

    await page.locator("aside").getByRole("button", { name: "New Database" }).last().click();
    const wizard = page.getByRole("region", { name: "Create database step" });
    const name = wizard.getByRole("textbox", { name: "Database Name" });
    await name.fill("orders");
    await wizard.getByRole("button", { name: "Next" }).click();
    await expect(wizard.getByText("Pebble", { exact: true })).toBeVisible();
    await expect(wizard.getByText("Raft", { exact: true })).toHaveCount(0);

    release();
    await expect.poll(() => recordedMode(page), { timeout: LOAD_TIMEOUT }).toEqual({ mode: "raft", nodes: 0 });

    // Still on the storage step, which now offers the multi-node backend.
    await expect(wizard.getByText("Raft", { exact: true })).toBeVisible();
    await expect(wizard.getByText("Pebble", { exact: true })).toBeVisible();
    await wizard.getByRole("button", { name: "Back" }).click();
    await expect(name).toHaveValue("orders");
  });

  test("a topology read that fails after a reconnect keeps the cluster recognized meanwhile", async ({ page }) => {
    const release = await openWithPeersHeld(page);
    let failTopology = (): void => {};
    const failed = new Promise<void>((resolve) => {
      failTopology = resolve;
    });
    // The newest route answers first: the reconnect's topology read waits here.
    await page.route(TOPOLOGY, async (route) => {
      await failed;
      await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"no leader"}' });
    });

    const aside = page.locator("aside");
    await aside.getByTitle("Disconnect", { exact: true }).click();
    const asked = page.waitForRequest(TOPOLOGY);
    await aside.getByText("This Server", { exact: true }).first().click();
    await asked;

    // The first connect's cluster answer arrives while that read is under way.
    release();
    await expect.poll(() => recordedMode(page), { timeout: LOAD_TIMEOUT }).toEqual({ mode: "raft", nodes: 0 });
    failTopology();

    // Topology was refused before and is not now, so it is offered once the
    // failed read was applied, and only in the group of a cluster.
    const cluster = aside.getByRole("group", { name: "Cluster", exact: true });
    await expect(cluster.getByRole("button", { name: "Topology", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(await recordedMode(page)).toEqual({ mode: "raft", nodes: 0 });
  });

  /** Another tab's edit of the saved profiles: what this page holds in memory is not told. */
  async function editSavedProfiles(page: Page, edit: { remove?: string; add?: object }): Promise<void> {
    await page.evaluate(({ remove, add }) => {
      const key = "qrdb:profiles:v1";
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]") as Array<{ id: string }>;
      const next: object[] = saved.filter((p) => p.id !== remove);
      if (add !== undefined) next.push(add);
      localStorage.setItem(key, JSON.stringify(next));
    }, edit);
  }

  const savedIds = (page: Page): Promise<string[]> =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem("qrdb:profiles:v1") ?? "[]") as Array<{ id: string }>).map((p) => p.id).sort(),
    );

  const savedProfile = (id: string, address: string): object => ({
    id,
    name: id,
    type: "external",
    external: { transport: "rest", address },
    builtin: id === "self",
    createdAt: "2026-01-01T00:00:00Z",
  });

  test("keeps a server another tab saved in the meantime", async ({ page }) => {
    const release = await openWithPeersHeld(page);
    await editSavedProfiles(page, { add: savedProfile("other", "https://other.test:9443") });

    release();
    await expect.poll(() => recordedMode(page), { timeout: LOAD_TIMEOUT }).toEqual({ mode: "raft", nodes: 0 });
    expect(await savedIds(page)).toEqual(["other", "self"]);
  });

  test("does not bring back a server another tab deleted in the meantime", async ({ page }) => {
    await page.addInitScript((value) => {
      localStorage.setItem("qrdb:profiles:v1", value);
    }, JSON.stringify([savedProfile("other", "https://other.test:9443")]));
    const release = await openWithPeersHeld(page);
    expect(await savedIds(page)).toEqual(["other", "self"]);
    await editSavedProfiles(page, { remove: "other" });

    release();
    await expect.poll(() => recordedMode(page), { timeout: LOAD_TIMEOUT }).toEqual({ mode: "raft", nodes: 0 });
    expect(await savedIds(page)).toEqual(["self"]);
  });

  test("does not write the saved list, so an edit another tab makes at that moment holds", async ({ page }) => {
    await page.addInitScript((value) => {
      localStorage.setItem("qrdb:profiles:v1", value);
    }, JSON.stringify([savedProfile("other", "https://other.test:9443")]));
    const release = await openWithPeersHeld(page);
    // The other tab deletes one server and adds another right after this
    // page's next read of the list, so before anything it writes from it.
    await page.evaluate((added) => {
      const key = "qrdb:profiles:v1";
      const read = Storage.prototype.getItem;
      Storage.prototype.getItem = function (this: Storage, name: string): string | null {
        const value = read.call(this, name);
        if (name === key) {
          Storage.prototype.getItem = read;
          const saved = JSON.parse(value ?? "[]") as Array<{ id: string }>;
          this.setItem(key, JSON.stringify([...saved.filter((p) => p.id !== "other"), added]));
        }
        return value;
      };
    }, savedProfile("added", "https://added.test:9443"));

    release();
    await expect.poll(() => recordedMode(page), { timeout: LOAD_TIMEOUT }).toEqual({ mode: "raft", nodes: 0 });
    expect(await savedIds(page)).toEqual(["added", "self"]);
  });

  test("leaves the saved entry alone once another tab gave it another address", async ({ page }) => {
    const release = await openWithPeersHeld(page);
    const moved = savedProfile("self", "https://moved.test:9443");
    await editSavedProfiles(page, { remove: "self", add: moved });

    release();
    // This page still talks to the server that answered, and shows its cluster.
    await expect(page.locator("aside").getByRole("group", { name: "Cluster", exact: true })).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });
    // The page records an answer in the same task that shows it, so a write for
    // the moved entry would be in place by now. The first answer's record stays,
    // for the address that gave it, and the entry is as the other tab saved it.
    const stored = await page.evaluate(() => ({
      record: JSON.parse(localStorage.getItem("qrdb:server-mode:v1:self") ?? "null") as unknown,
      profiles: JSON.parse(localStorage.getItem("qrdb:profiles:v1") ?? "null") as unknown,
    }));
    expect(stored).toEqual({
      record: { address: new URL(page.url()).origin, serverMode: "standalone", clusterNodeCount: 0 },
      profiles: [moved],
    });
  });
});
