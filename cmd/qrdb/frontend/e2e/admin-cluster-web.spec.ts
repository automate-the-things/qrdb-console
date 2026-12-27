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
 * Cluster pages over the web (REST) transport, where the node answers state
 * hashes and join requests: the shard sheet shows only the selected shard's
 * hashes, and a join request is approved under an explicit node id.
 */

import type { Page, Route } from "@playwright/test";
import { defaultWebMockState, webTest as test, expect } from "./fixtures/web-mode-mock.ts";
import type { WebMockTopology } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;

const twoShards: WebMockTopology = {
  node_id: "web-mock-node-1",
  raft_address: "127.0.0.1:63001",
  shard_count: 2,
  shards: [
    {
      shard_id: 1,
      replica_id: 1,
      is_leader: true,
      leader_id: 1,
      nodes: { "1": "127.0.0.1:63001" },
    },
    {
      shard_id: 2,
      replica_id: 1,
      is_leader: true,
      leader_id: 1,
      nodes: { "1": "127.0.0.1:63001" },
    },
  ],
};

function hashesBody(shardId: number, appliedIndex: number, hash: string): string {
  return JSON.stringify({
    node_id: "web-mock-node-1",
    replicas: [
      {
        tenant_id: "",
        shard_id: shardId,
        replica_id: 1,
        applied_index: appliedIndex,
        records: 3,
        hash,
        error: "",
      },
    ],
  });
}

async function openTopology(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator("aside").getByText("Topology").click();
  await expect(page.locator("main").getByTestId("topology-shard-row")).toHaveCount(2, {
    timeout: LOAD_TIMEOUT,
  });
}

async function selectSheet(page: Page, sheet: string): Promise<void> {
  await page.evaluate((s) => {
    const [path] = window.location.hash.split("?");
    window.location.hash = `${path}?sheet=${s}`;
  }, sheet);
}

test.describe("Topology shard sheet (web/REST transport)", () => {
  test.use({ webMockState: { ...defaultWebMockState, topology: twoShards } });

  test("a late answer for the shard left behind does not overwrite the selected shard", async ({
    page,
  }) => {
    let releaseA: () => void = () => {};
    const aHeld = new Promise<void>((resolve) => (releaseA = resolve));
    let aAsked = false;
    await page.route("**/admin/state-hashes**", async (route: Route) => {
      const shard = new URL(route.request().url()).searchParams.get("shard");
      if (shard === "1") {
        aAsked = true;
        await aHeld;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: hashesBody(1, 11, "a".repeat(64)),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: hashesBody(2, 22, "b".repeat(64)),
      });
    });
    await openTopology(page);

    await selectSheet(page, "1");
    await expect.poll(() => aAsked, { timeout: LOAD_TIMEOUT }).toBe(true);
    await selectSheet(page, "2");
    const sheet = page.getByTestId("topology-sheet");
    await expect(sheet.getByRole("heading", { name: "Shard 2" })).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });
    const hashes = page.getByTestId("topology-sheet-hashes");
    await expect(hashes).toContainText("index 22", { timeout: LOAD_TIMEOUT });

    releaseA();
    // Give shard 1's answer time to arrive, then check it changed nothing.
    await page.waitForResponse((r) => r.url().includes("shard=1"));
    await expect(hashes).toContainText("index 22");
    await expect(hashes).toContainText("b".repeat(64));
    await expect(hashes).not.toContainText("a".repeat(64));
  });
});

/** Opens the Cluster page, which also reads the node compaction policy: unset. */
async function openCluster(page: Page): Promise<void> {
  await page.route("**/admin/node-compaction", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
  );
  await page.goto("/");
  await page.locator("aside").getByRole("button", { name: "Cluster", exact: true }).click();
  await expect(page.getByTestId("cluster-members")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

test.describe("Join token (web/REST transport)", () => {
  test.use({ webMockState: { ...defaultWebMockState, topology: twoShards } });

  /** Answers a mint with a token, or 503 while `refuse` is set; waits for `held` first. */
  async function routeMint(page: Page): Promise<{ refuse: boolean; held: Promise<void> | null }> {
    const mint = { refuse: false, held: null as Promise<void> | null };
    await page.route("**/v1/cluster/join-tokens", async (route) => {
      if (mint.held !== null) await mint.held;
      await route.fulfill({
        status: mint.refuse ? 503 : 200,
        contentType: "application/json",
        body: JSON.stringify(
          mint.refuse
            ? { error: "no leader to mint" }
            : { token: "token-for-node-4", expires_at: "2026-12-02T00:00:00Z" },
        ),
      });
    });
    return mint;
  }

  async function mintToken(page: Page): Promise<void> {
    await page.getByTestId("join-node-id").fill("node-4");
    await page.getByTestId("join-token-mint").click();
    await expect(page.getByTestId("join-token-result")).toContainText("token-for-node-4", { timeout: LOAD_TIMEOUT });
  }

  test("a mint that fails drops the token before it", async ({ page }) => {
    const mint = await routeMint(page);
    await openCluster(page);
    await mintToken(page);

    mint.refuse = true;
    await page.getByTestId("join-token-mint").click();
    await expect(page.getByText("no leader to mint")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("join-token-result")).toHaveCount(0);
  });

  test("a mint the form refuses drops the token before it", async ({ page }) => {
    await routeMint(page);
    await openCluster(page);
    await mintToken(page);

    await page.getByTestId("join-ttl").fill("0");
    await page.getByTestId("join-token-mint").click();
    await expect(page.getByText("Enter the new node's id, and a TTL in whole seconds or none.")).toBeVisible();
    await expect(page.getByTestId("join-token-result")).toHaveCount(0);
  });

  test("an edit of the node id drops the token", async ({ page }) => {
    await routeMint(page);
    await openCluster(page);
    await mintToken(page);

    await page.getByTestId("join-node-id").fill("node-5");
    await expect(page.getByTestId("join-token-result")).toHaveCount(0);
  });

  test("a token that arrives after the node id changed is not shown", async ({ page }) => {
    const mint = await routeMint(page);
    let release: () => void = () => {};
    mint.held = new Promise<void>((resolve) => (release = resolve));
    await openCluster(page);
    await page.getByTestId("join-node-id").fill("node-4");
    const asked = page.waitForRequest("**/v1/cluster/join-tokens");
    await page.getByTestId("join-token-mint").click();
    await asked;

    await page.getByTestId("join-node-id").fill("node-5");
    release();
    await expect(page.getByText("The node id changed while the token for node-4 was minted")).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });
    await expect(page.getByTestId("join-token-result")).toHaveCount(0);
  });
});

test.describe("Drain (web/REST transport)", () => {
  test.use({ webMockState: { ...defaultWebMockState, topology: twoShards } });

  test("the member table shows the new leader after a drain", async ({ page }) => {
    let drained = false;
    await page.route("**/drain", async (route) => {
      drained = true;
      await route.fulfill({ status: 204, body: "" });
    });
    await page.route("**/peers", (route) => {
      const leader = drained ? 2 : 1;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          shards: [
            {
              shard_id: 1,
              leader_id: leader,
              peers: [1, 2].map((id) => ({
                replica_id: id,
                address: `10.0.0.${id}:63001`,
                is_leader: id === leader,
              })),
            },
          ],
        }),
      });
    });
    await openCluster(page);
    const row = (address: string) => page.getByTestId("cluster-member-row").filter({ hasText: address });
    await expect(row("10.0.0.1:63001")).toContainText("Leader", { timeout: LOAD_TIMEOUT });

    await page.getByTestId("cluster-drain").click();
    await page.getByTestId("cluster-drain-confirm").getByRole("button", { name: "Drain node" }).click();
    await expect(page.getByText("Node drained")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(row("10.0.0.2:63001")).toContainText("Leader", { timeout: LOAD_TIMEOUT });
    await expect(row("10.0.0.1:63001")).toContainText("Follower");
  });
});

test.describe("Join request approval (web/REST transport)", () => {
  test.use({ webMockState: { ...defaultWebMockState, topology: twoShards } });

  test("approve stays off until a node id is given, then sends it", async ({ page }) => {
    // The Cluster page also reads the node compaction policy: unset.
    await page.route("**/admin/node-compaction", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
    );
    await page.route("**/v1/cluster/join-requests", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          requests: [
            {
              id: "jr-1",
              node_uri: "qrdb://node-4",
              submitted_at: "2026-11-30T00:00:00Z",
              expires_at: "2026-12-01T00:00:00Z",
            },
          ],
        }),
      }),
    );
    let approved: unknown = null;
    await page.route("**/v1/cluster/join-requests/approve", async (route) => {
      approved = route.request().postDataJSON();
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
    await page.goto("/");
    await page.locator("aside").getByRole("button", { name: "Cluster", exact: true }).click();
    await page.getByTestId("cluster-join-request-row").first().click({ timeout: LOAD_TIMEOUT });

    const sheet = page.getByTestId("cluster-join-sheet");
    await expect(sheet.getByTestId("cluster-join-node-id-required")).toHaveText(
      "Enter the node id to approve this request.",
    );
    await expect(sheet.getByTestId("cluster-join-approve")).toBeDisabled();

    await sheet.getByTestId("cluster-join-node-id").fill("node-4");
    await expect(sheet.getByTestId("cluster-join-node-id-required")).toHaveCount(0);
    await sheet.getByTestId("cluster-join-approve").click();
    await expect
      .poll(() => JSON.stringify(approved), { timeout: LOAD_TIMEOUT })
      .toContain("node-4");
    await expect(sheet).toBeHidden({ timeout: LOAD_TIMEOUT });
  });
});
