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

// E2E: the two texts of the Tenants page that tell a share holder how to seal
// a Shamir tenant barrier (TenantLifecycleSection) name the whole command.

import { test, expect, secondLaunchEmbeddedState, injectError, clearError } from "./fixtures/wails-mock.ts";
import type { MockState } from "./fixtures/wails-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;
const SEAL_COMMAND =
  "qrdb tenant barrier-quorum submit --op seal --tenant-id default --username <holder> --envelope <envelope-file> --key <key-file>";

const shamirTenant: MockState = {
  ...secondLaunchEmbeddedState,
  tenants: [
    {
      id: "default",
      name: "Default Tenant",
      quotas: null,
      status: "active",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ],
  tenantBarriers: {
    default: { sealed: false, initialized: true, strategy: "shamir", shamir_threshold: 2, shamir_total: 3 },
  },
};

async function openTenants(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.locator("aside").getByText("Tenants").click();
  await expect(page.getByTestId("tenant-lifecycle")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

test.describe("Admin - The holders' seal command of a tenant barrier", () => {
  test.use({ mockState: shamirTenant });

  test("the quorum instructions give the whole command", async ({ page }) => {
    await openTenants(page);
    await page.getByTestId("tenant-seal-btn-default").click();
    await expect(page.getByTestId("tenant-seal-quorum")).toContainText(SEAL_COMMAND, { timeout: LOAD_TIMEOUT });
  });

  test("a refused seal gives the whole command", async ({ page }) => {
    await openTenants(page);
    await injectError(page, "TenantBinding.BarrierStatus", "status unavailable");
    await page.getByTestId("tenant-seal-btn-default").click();
    await page.getByTestId("tenant-lifecycle-confirm-confirm").click();
    await expect(page.getByTestId("tenant-lifecycle-outcome")).toContainText(SEAL_COMMAND, { timeout: LOAD_TIMEOUT });
    await clearError(page, "TenantBinding.BarrierStatus");
  });
});
