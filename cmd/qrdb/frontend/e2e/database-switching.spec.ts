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

import {
  test,
  expect,
  secondLaunchEmbeddedState,
} from "./fixtures/wails-mock.ts";

/** Timeout for async DOM operations. */
const LOAD_TIMEOUT = 10_000;

// ---------------------------------------------------------------------------
// Mock state with multiple databases on different backends.
// ---------------------------------------------------------------------------

const multiDbState = {
  ...secondLaunchEmbeddedState,
  databases: [
    { name: "alpha", backend: "pebble", status: "open" },
    { name: "beta", backend: "memory", status: "open" },
    { name: "gamma", backend: "pebble", status: "open" },
  ],
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe("Database Switching", () => {
  test.use({ mockState: multiDbState });

  test("sidebar shows all databases", async ({ page }) => {
    await page.goto("/");

    const sidebar = page.locator("aside");
    await expect(sidebar.getByText("alpha")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(sidebar.getByText("beta")).toBeVisible();
    await expect(sidebar.getByText("gamma")).toBeVisible();
  });

  test("clicking database loads its workspace", async ({ page }) => {
    await page.goto("/");

    const sidebar = page.locator("aside");
    await sidebar.getByText("alpha").click();

    await expect(
      page.locator(".breadcrumbs").getByText("alpha", { exact: false }),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });
  });

  test("switching databases updates workspace", async ({ page }) => {
    await page.goto("/");

    const sidebar = page.locator("aside");

    // Select alpha first.
    await sidebar.getByText("alpha").click();
    await expect(
      page.locator(".breadcrumbs").getByText("alpha", { exact: false }),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });

    // Switch to beta.
    await sidebar.getByText("beta").click();
    await expect(
      page.locator(".breadcrumbs").getByText("beta", { exact: false }),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });

    // alpha heading must no longer be the active workspace heading.
    await expect(
      page.locator("main").getByRole("heading", { name: "alpha" }),
    ).not.toBeVisible();
  });

  test("KV operation on selected database works", async ({ page }) => {
    await page.goto("/");

    // Navigate to the alpha database.
    const sidebar = page.locator("aside");
    await sidebar.getByText("alpha").click();
    await expect(
      page.locator(".breadcrumbs").getByText("alpha", { exact: false }),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });

    // Open the create entry panel.
    await page.getByRole("button", { name: "Create entry" }).click();
    await expect(page.getByRole("heading", { name: "Create entry" })).toBeVisible();

    // Fill in key and value.
    await page.locator("input[placeholder='Enter key']").fill("switch-test-key");
    await page.locator("textarea[placeholder='Enter value (supports JSON)']").fill("switch-test-value");

    // Submit.
    await page.getByRole("button", { name: "Create", exact: true }).last().click();

    // Verify success toast.
    await expect(
      page.getByText('Created "switch-test-key"'),
    ).toBeVisible({ timeout: 5_000 });

    // Verify the entry is shown in the table.
    await expect(page.getByText("switch-test-key").first()).toBeVisible();
  });
});
