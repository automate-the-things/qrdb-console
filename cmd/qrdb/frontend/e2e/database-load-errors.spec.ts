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
 * A refused read of the database list, one database or the volume pool
 * catalog says so and offers Retry; it never reads as "nothing here".
 */

import {
  test,
  expect,
  secondLaunchEmbeddedState,
  injectError,
  clearError,
  type MockState,
} from "./fixtures/wails-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;

const withDatabases: MockState = {
  ...secondLaunchEmbeddedState,
  databases: [{ name: "orders", backend: "pebble", status: "open" }],
};

async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function gotoDatabases(page: Page): Promise<void> {
  await page.locator('aside button[title="Databases"]').click();
  await expect(page.locator(".breadcrumbs").getByText("Databases")).toBeVisible();
}

async function gotoVolumePools(page: Page): Promise<void> {
  await page.locator("aside").getByText("Volume Pools").click();
  await expect(page.locator(".breadcrumbs").getByText("Volume Pools")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function seedPool(page: Page, name: string): Promise<void> {
  await page.evaluate(async (n) => {
    const w = window as unknown as {
      go: { main: { VolumePoolBinding: { Create: (req: unknown) => Promise<unknown> } } };
    };
    await w.go.main.VolumePoolBinding.Create({ name: n });
  }, name);
}

test.describe("Database list", () => {
  test.describe("with databases", () => {
    test.use({ mockState: withDatabases });

    test("a refused list says so, and Retry loads it", async ({ page }) => {
      await openApp(page);
      await injectError(page, "DatabaseBinding.List", "list refused");
      await gotoDatabases(page);

      const main = page.locator("main");
      const block = main.getByTestId("database-list-error");
      await expect(block).toContainText("could not be loaded", { timeout: LOAD_TIMEOUT });
      await expect(main.getByText("No databases")).toHaveCount(0);

      // A second refusal keeps the block.
      await block.getByRole("button", { name: "Retry" }).click();
      await expect(block.getByRole("button", { name: "Retry" })).toBeEnabled();
      await expect(main.getByText("No databases")).toHaveCount(0);

      await clearError(page, "DatabaseBinding.List");
      await block.getByRole("button", { name: "Retry" }).click();
      await expect(main.getByText("orders", { exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
      await expect(block).toHaveCount(0);
    });

    test("rows already loaded stay when a refresh is refused", async ({ page }) => {
      await openApp(page);
      await gotoDatabases(page);
      const main = page.locator("main");
      await expect(main.getByText("orders", { exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });

      await injectError(page, "DatabaseBinding.List", "list refused");
      await main.getByRole("button", { name: "Refresh" }).click();
      await expect(main.getByTestId("database-list-error")).toBeVisible({ timeout: LOAD_TIMEOUT });
      await expect(main.getByText("orders", { exact: true })).toBeVisible();
    });

    test("a refused detail says so, and Retry loads it", async ({ page }) => {
      await openApp(page);
      await gotoDatabases(page);
      const main = page.locator("main");
      await expect(main.getByText("orders", { exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });

      await injectError(page, "DatabaseBinding.Get", "get refused");
      await main.getByText("orders", { exact: true }).click();
      const block = main.getByTestId("database-detail-error");
      await expect(block).toContainText("could not be loaded", { timeout: LOAD_TIMEOUT });
      await expect(main.getByTestId("database-info")).toHaveCount(0);

      await clearError(page, "DatabaseBinding.Get");
      await block.getByRole("button", { name: "Retry" }).click();
      await expect(main.getByTestId("database-info")).toBeVisible({ timeout: LOAD_TIMEOUT });
      await expect(block).toHaveCount(0);
    });
  });

  test.describe("with no databases", () => {
    test.use({ mockState: secondLaunchEmbeddedState });

    test("an empty answer still reads as no databases", async ({ page }) => {
      await openApp(page);
      await gotoDatabases(page);
      const main = page.locator("main");
      await expect(main.getByText("No databases", { exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
      await expect(main.getByTestId("database-list-error")).toHaveCount(0);
    });
  });
});

test.describe("Volume pool list", () => {
  test.use({ mockState: secondLaunchEmbeddedState });

  test("a refused list says so, and Retry loads it", async ({ page }) => {
    await openApp(page);
    await seedPool(page, "fast");
    await injectError(page, "VolumePoolBinding.List", "catalog refused");
    await gotoVolumePools(page);

    const main = page.locator("main");
    const block = main.getByTestId("volume-pool-list-error");
    await expect(block).toContainText("could not be loaded", { timeout: LOAD_TIMEOUT });
    await expect(main.getByText("No volume pools")).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Create Pool" })).toBeEnabled();

    await clearError(page, "VolumePoolBinding.List");
    await block.getByRole("button", { name: "Retry" }).click();
    await expect(main.getByRole("cell", { name: "fast", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(block).toHaveCount(0);
  });

  test("rows already loaded stay when a later read is refused", async ({ page }) => {
    await openApp(page);
    await seedPool(page, "fast");
    await gotoVolumePools(page);
    const main = page.locator("main");
    await main.getByRole("cell", { name: "fast", exact: true }).click();
    await expect(main.getByTestId("volume-pool-detail-name")).toHaveText("fast", { timeout: LOAD_TIMEOUT });

    // Back reads the catalog again.
    await injectError(page, "VolumePoolBinding.List", "catalog refused");
    await main.getByTestId("volume-pool-back").click();
    await expect(main.getByTestId("volume-pool-list-error")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(main.getByRole("cell", { name: "fast", exact: true })).toBeVisible();
  });

  test("an empty answer still reads as no volume pools", async ({ page }) => {
    await openApp(page);
    await gotoVolumePools(page);
    const main = page.locator("main");
    await expect(main.getByText("No volume pools in the catalog.")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(main.getByTestId("volume-pool-list-error")).toHaveCount(0);
  });
});
