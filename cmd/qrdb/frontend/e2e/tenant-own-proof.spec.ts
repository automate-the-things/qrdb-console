/**
 * Copyright (c) 2026 Jeremy Hahn
 * Copyright (c) 2026 Automate The Things, LLC
 *
 * This file is part of qrdb-console.
 *
 * qrdb-console is dual-licensed:
 *
 * 1. GNU Affero General Public License v3.0 (AGPL-3.0)
 *    See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html
 *
 * 2. Commercial License
 *    Contact licensing@automatethethings.com for commercial licensing options.
 */

/**
 * Own-tenant proof (lib/ownTenant.ts): the tenant detail page asks the
 * server whether it is the caller's own tenant and exposes the answer as
 * data-own-tenant on the page root. Only a server success proves it.
 */

import { test, expect, secondLaunchEmbeddedState, injectError } from "./fixtures/wails-mock.ts";
import type { MockState } from "./fixtures/wails-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;

async function openTenantList(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.locator("aside").getByText("Tenants").click();
  await expect(page.locator(".breadcrumbs").getByText("Tenants")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function openDefaultTenant(page: Page): Promise<void> {
  await page.locator("tbody tr").filter({ hasText: "default" }).first().locator("td").nth(1).click();
  await expect(page.getByRole("heading", { name: "Trust Anchors" })).toBeVisible({ timeout: LOAD_TIMEOUT });
}

const root = (page: Page) => page.locator("[data-own-tenant]");

test.describe("Admin - Tenant own-tenant proof", () => {
  test.describe("own tenant", () => {
    test.use({ mockState: { ...secondLaunchEmbeddedState, trustAnchors: {} } satisfies MockState });

    test("the caller's own tenant is proven", async ({ page }) => {
      await openTenantList(page);
      await openDefaultTenant(page);
      await expect(root(page)).toHaveAttribute("data-own-tenant", "proven", { timeout: LOAD_TIMEOUT });
    });

    test("a failing proof read is not proven", async ({ page }) => {
      await openTenantList(page);
      await injectError(page, "TenantBinding.ListTrustAnchors", "permission denied");
      await openDefaultTenant(page);
      await expect(root(page)).toHaveAttribute("data-own-tenant", "unproven", { timeout: LOAD_TIMEOUT });
    });
  });

  test.describe("another tenant", () => {
    test.use({
      mockState: { ...secondLaunchEmbeddedState, trustAnchors: {}, callerTenant: "acme" } satisfies MockState,
    });

    test("another tenant's page is not proven", async ({ page }) => {
      await openTenantList(page);
      await openDefaultTenant(page);
      await expect(root(page)).toHaveAttribute("data-own-tenant", "unproven", { timeout: LOAD_TIMEOUT });
    });
  });
});
