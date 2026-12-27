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

async function answer(page: Page, pattern: string, status: number, body: unknown): Promise<void> {
  await page.route(pattern, (route) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }),
  );
}

const refuse = (page: Page, pattern: string): Promise<void> => answer(page, pattern, 403, { error: "forbidden" });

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

  /** The mode and node count saved for the built-in server. */
  function recordedMode(page: Page): Promise<unknown> {
    return page.evaluate(() => {
      const profiles = JSON.parse(localStorage.getItem("qrdb:profiles:v1") ?? "[]") as Array<{
        id: string;
        serverMode?: string;
        clusterNodeCount?: number;
      }>;
      const self = profiles.find((p) => p.id === "self");
      return { mode: self?.serverMode, nodes: self?.clusterNodeCount };
    });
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
