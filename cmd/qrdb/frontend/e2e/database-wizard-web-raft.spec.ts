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
 * Database creation wizard in the browser, on a three-node Raft server: the
 * cluster settings it asks for, reviews and sends.
 */

import {
  webTest as test,
  expect,
  defaultWebMockState,
  threeNodeTopology,
} from "./fixtures/web-mode-mock.ts";
import type { Locator, Page } from "@playwright/test";

const STEP_TIMEOUT = 10_000;

interface CreateBody {
  readonly name: string;
  readonly backend: string;
  readonly dataDir?: string;
  readonly replicas?: number;
  readonly dedicatedWal?: boolean;
  readonly raft?: { readonly clusterMode: string; readonly localNodeCount: number };
}

/**
 * Answers POST /v1/databases as the server does and records each body. The
 * created database stays out of the mocked list, so the wizard closes without
 * opening it.
 */
async function captureCreates(page: Page): Promise<CreateBody[]> {
  const bodies: CreateBody[] = [];
  await page.route("**/v1/databases", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }
    const body = route.request().postDataJSON() as CreateBody;
    bodies.push(body);
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ name: body.name, backend: body.backend, status: "open" }),
    });
  });
  return bodies;
}

async function expectStep(page: Page, heading: string): Promise<void> {
  await expect(page.getByRole("heading", { name: heading })).toBeVisible({ timeout: STEP_TIMEOUT });
}

async function next(page: Page): Promise<void> {
  await page.locator("main").getByRole("button", { name: "Next" }).click();
}

/** Opens the wizard, names the database and stops on the storage step. */
async function walkToStorage(page: Page, name: string): Promise<void> {
  await page.goto("/");
  await page.locator("aside").getByText("New Database").click({ timeout: STEP_TIMEOUT });
  await expectStep(page, "Database Name & Engine");
  await page.locator("#db-name").fill(name);
  await next(page);
  await expectStep(page, "Storage Backend");
}

/** Chooses the Raft backend and stops on the Raft step. */
async function walkToRaft(page: Page, name: string): Promise<void> {
  await walkToStorage(page, name);
  await page.locator('input[name="db-storage-backend"][value="raft"]').check();
  await next(page);
  await expectStep(page, "Raft Configuration");
}

/** From the protocols step to the review, with no protocol and no barrier. */
async function walkFromProtocolsToReview(page: Page): Promise<void> {
  await expectStep(page, "Protocols");
  await next(page);
  await expectStep(page, "Database Encryption Barrier");
  await next(page);
  await expectStep(page, "Review Configuration");
}

/** The review row with this label. */
function reviewRow(page: Page, label: string): Locator {
  return page.locator("main").getByText(label, { exact: true }).locator("..");
}

async function create(page: Page): Promise<void> {
  await page.locator("main").getByRole("button", { name: "Create Database" }).click();
  await expect(page.getByTestId("database-wizard")).toBeHidden({ timeout: STEP_TIMEOUT });
}

test.describe("Database Wizard - Raft server in the browser", () => {
  test.use({ webMockState: { ...defaultWebMockState, topology: threeNodeTopology } });

  test("the Raft step asks only what the create request carries", async ({ page }) => {
    await walkToRaft(page, "web-options");

    // The server refuses cluster mode "none" on a Raft database, and a
    // database has no shard count.
    const modes = page.locator("#db-cluster-mode option");
    await expect.soft(modes).toHaveCount(2);
    await expect.soft(page.locator('#db-cluster-mode option[value="none"]')).toHaveCount(0);
    await expect.soft(page.locator("#db-shard-count")).toHaveCount(0);
    const main = page.locator("main");
    await expect.soft(main.getByText(/Total raft groups/)).toHaveCount(0);
    await expect.soft(main.getByText(/shard|partition/i)).toHaveCount(0);
    await expect(main.getByText("Raft Groups", { exact: true })).toBeVisible();
  });

  test("a distributed database is reviewed and sent as chosen", async ({ page }) => {
    const bodies = await captureCreates(page);
    await walkToRaft(page, "web-distributed");
    await page.locator("#db-cluster-mode").selectOption("distributed");
    await page.locator("#db-replication-factor").fill("3");
    await page.getByTestId("db-dedicated-wal-toggle").check();
    await next(page);
    await walkFromProtocolsToReview(page);

    await expect(reviewRow(page, "Backend")).toContainText("Raft");
    await expect(reviewRow(page, "Cluster Mode")).toContainText("Distributed");
    await expect(reviewRow(page, "Replicas")).toContainText("3");
    await expect(reviewRow(page, "Dedicated WAL")).toContainText("Enabled");
    // Empty on a server that assigns the nodes itself.
    await expect(reviewRow(page, "Raft Address")).toHaveCount(0);
    await expect(reviewRow(page, "Peers")).toHaveCount(0);
    await expect(reviewRow(page, "Data Directory")).toHaveCount(0);

    await create(page);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      name: "web-distributed",
      backend: "raft",
      replicas: 3,
      dedicatedWal: true,
      raft: { clusterMode: "distributed" },
    });
  });

  test("a local database is reviewed and sent as chosen", async ({ page }) => {
    const bodies = await captureCreates(page);
    await walkToRaft(page, "web-local");
    await page.locator("#db-cluster-mode").selectOption("local");
    await page.locator("#db-local-node-count").fill("2");
    await next(page);
    await walkFromProtocolsToReview(page);

    await expect(reviewRow(page, "Cluster Mode")).toContainText("Local Development");
    await expect(reviewRow(page, "Local Nodes")).toContainText("2");
    await expect(reviewRow(page, "Replicas")).toContainText("1");
    await expect(reviewRow(page, "Dedicated WAL")).toContainText("Disabled");

    await create(page);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.raft).toMatchObject({ clusterMode: "local", localNodeCount: 2 });
  });

  test("the Raft step is part of the wizard for the Raft backend only", async ({ page }) => {
    const bodies = await captureCreates(page);
    await walkToStorage(page, "web-steps");
    await expect(page.locator('input[name="db-storage-backend"][value="pebble"]')).toBeChecked();
    await next(page);
    await expectStep(page, "Protocols");

    // Choosing the Raft backend brings the step in, and leaving it takes the
    // step out again.
    const back = page.locator("main").getByRole("button", { name: "Back" });
    await back.click();
    await expectStep(page, "Storage Backend");
    await page.locator('input[name="db-storage-backend"][value="raft"]').check();
    await next(page);
    await expectStep(page, "Raft Configuration");
    await page.locator("#db-replication-factor").fill("3");
    await next(page);
    await expectStep(page, "Protocols");
    await back.click();
    await back.click();
    await expectStep(page, "Storage Backend");
    await page.locator('input[name="db-storage-backend"][value="pebble"]').check();
    await next(page);
    await walkFromProtocolsToReview(page);

    await create(page);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.backend).toBe("pebble");
    expect(bodies[0]).not.toHaveProperty("raft");
    expect(bodies[0]).not.toHaveProperty("replicas");
  });

  test("the review of a pebble database shows its storage and no Raft settings", async ({ page }) => {
    // The Raft backend is configured first and then dropped: what the Raft
    // step stored must not show for another backend.
    await walkToRaft(page, "web-pebble");
    await next(page);
    await expectStep(page, "Protocols");
    await page.locator("main").getByRole("button", { name: "Back" }).click();
    await expectStep(page, "Raft Configuration");
    await page.locator("main").getByRole("button", { name: "Back" }).click();
    await expectStep(page, "Storage Backend");
    await page.locator('input[name="db-storage-backend"][value="pebble"]').check();
    await page.locator("#data-dir-input").fill("/srv/web-pebble");
    await next(page);
    await walkFromProtocolsToReview(page);

    await expect(reviewRow(page, "Backend")).toContainText("Pebble");
    await expect(reviewRow(page, "Data Directory")).toContainText("/srv/web-pebble");
    await expect(reviewRow(page, "Cluster Mode")).toHaveCount(0);
    await expect(reviewRow(page, "Replicas")).toHaveCount(0);
    await expect(reviewRow(page, "Dedicated WAL")).toHaveCount(0);
  });
});
