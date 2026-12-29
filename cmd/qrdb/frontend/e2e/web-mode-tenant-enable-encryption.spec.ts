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
 * Web-mode (RestClient) mocked-tier coverage for the TenantManager per-tenant
 * "Enable Encryption" migration wizard.
 *
 * This mirrors the system-scope wizard test (web-mode-enable-encryption.spec.ts)
 * but drives a single tenant whose DEDICATED barrier was committed with the
 * "none" strategy. The wizard POSTs /v1/barrier/enable-encryption carrying that
 * tenant's tenant_id, then polls GET /v1/tenants/{id}/barrier/status until the
 * reported strategy changes from "none" to the keyed strategy — mirroring the
 * asynchronous, 202-style migration contract.
 */

import { webTest as test, expect } from "./fixtures/web-mode-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;

const TENANT_ID = "acme";

/** A snake_case tenant record (dedicated barrier isolation) as returned by REST. */
const tenantRecord = {
  id: TENANT_ID,
  name: "Acme Corp",
  isolation_type: "barrier",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

/** Installs the tenant list route. */
async function installTenantList(page: Page): Promise<void> {
  // The Tenants page also reads the deleted-tenants list (#1891).
  await page.route("**/v1/tenants/deleted/list**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ tombstones: [] }) }),
  );
  await page.route("**/v1/tenants/list", (route) => {
    void route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ tenants: [tenantRecord], total: 1 }),
    });
  });
}

/** Boots the app and navigates to the Tenants admin view. */
async function openTenants(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.locator(".breadcrumbs").getByText("Home"),
  ).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.locator("aside").getByText("Tenants").click();
  await expect(
    page.locator(".breadcrumbs").getByText("Tenants"),
  ).toBeVisible({ timeout: LOAD_TIMEOUT });
}

test.describe("Web mode - tenant enable encryption wizard", () => {
  test("migrates a tenant 'none' barrier to passphrase and shows success", async ({
    page,
  }) => {
    await installTenantList(page);

    // Staged tenant barrier status: returns "none" until the migration POST
    // flips it to "passphrase", emulating the asynchronous server-side migration.
    let strategy = "none";
    await page.route(`**/v1/tenants/${TENANT_ID}/barrier/status`, (route) => {
      void route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          tenant_id: TENANT_ID,
          sealed: false,
          initialized: true,
          strategy,
          hardware_backed: false,
        }),
      });
    });

    let enableCalled = false;
    let enableBody: Record<string, unknown> | null = null;
    await page.route("**/v1/barrier/enable-encryption", (route) => {
      enableCalled = true;
      enableBody = route.request().postDataJSON() as Record<string, unknown>;
      // Migration completes asynchronously; the next status poll sees the key.
      strategy = "passphrase";
      void route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ status: "migration_started", scope: "tenant" }),
      });
    });

    await openTenants(page);

    // The per-tenant Enable Encryption trigger lives in the Encryption barriers
    // section and is suffixed with the tenant id.
    await page.getByTestId(`tenant-enable-encryption-btn-${TENANT_ID}`).click();

    // The wizard opens for this tenant.
    await expect(page.getByTestId("tenant-enable-encryption-wizard")).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });

    // Choose the passphrase strategy and supply a passphrase.
    await page
      .getByTestId("tenant-enable-encryption-strategy")
      .selectOption("passphrase");
    await page
      .getByTestId("tenant-enable-encryption-passphrase")
      .fill("hunter2hunter2");
    await page.getByTestId("tenant-enable-encryption-submit").click();
    // Re-encrypting cannot be undone, so the migration starts only once confirmed.
    await page.getByTestId("tenant-enable-encryption-confirm-confirm").click();

    // The UI transitions to the in-progress state...
    await expect(page.getByTestId("tenant-enable-encryption-progress")).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });

    // ...then the poll observes the keyed strategy and the success state shows.
    await expect(page.getByTestId("tenant-enable-encryption-success")).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });
    await expect(page.getByTestId("tenant-enable-encryption-success")).toContainText(
      "passphrase",
    );

    // The request targeted THIS tenant (tenant_id set) and carried the
    // passphrase + strategy under the snake_case wire contract.
    expect(enableCalled).toBe(true);
    expect(enableBody).not.toBeNull();
    const body = enableBody as unknown as Record<string, unknown>;
    expect(body.tenant_id).toBe(TENANT_ID);
    expect(body.strategy).toBe("passphrase");
    // The passphrase is []byte on the server so it can be zeroized: base64
    // on the wire.
    expect(body.passphrase).toBe(btoa("hunter2hunter2"));
  });

  test("surfaces a 409 migration-in-progress rejection as an error toast", async ({
    page,
  }) => {
    await installTenantList(page);
    await page.route(`**/v1/tenants/${TENANT_ID}/barrier/status`, (route) => {
      void route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          tenant_id: TENANT_ID,
          sealed: false,
          initialized: true,
          strategy: "none",
          hardware_backed: false,
        }),
      });
    });
    await page.route("**/v1/barrier/enable-encryption", (route) => {
      void route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: "a migration is already in progress" }),
      });
    });

    await openTenants(page);

    await page.getByTestId(`tenant-enable-encryption-btn-${TENANT_ID}`).click();
    await expect(page.getByTestId("tenant-enable-encryption-wizard")).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });
    await page
      .getByTestId("tenant-enable-encryption-strategy")
      .selectOption("passphrase");
    await page
      .getByTestId("tenant-enable-encryption-passphrase")
      .fill("hunter2hunter2");
    await page.getByTestId("tenant-enable-encryption-submit").click();
    // Re-encrypting cannot be undone, so the migration starts only once confirmed.
    await page.getByTestId("tenant-enable-encryption-confirm-confirm").click();

    // The 409 surfaces as an error toast carrying the status and server message.
    // The toast carries the server's reason (errorText), not the status line.
    const alert = page.locator('[role="alert"]').filter({ hasText: "already in progress" });
    await expect(alert).toBeVisible({ timeout: LOAD_TIMEOUT });

    // The wizard must NOT advance to the in-progress or success state.
    await expect(page.getByTestId("tenant-enable-encryption-progress")).toHaveCount(0);
    await expect(page.getByTestId("tenant-enable-encryption-success")).toHaveCount(0);
  });

  test("refuses Shamir numbers the server cannot build before it asks for confirmation", async ({
    page,
  }) => {
    await installTenantList(page);
    await page.route(`**/v1/tenants/${TENANT_ID}/barrier/status`, (route) =>
      route.fulfill({
        json: {
          tenant_id: TENANT_ID,
          sealed: false,
          initialized: true,
          strategy: "none",
          hardware_backed: false,
        },
      }),
    );
    const sent: Record<string, unknown>[] = [];
    await page.route("**/v1/barrier/enable-encryption", (route) => {
      sent.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ json: { status: "migration_started", scope: "tenant" } });
    });

    await openTenants(page);
    await page.getByTestId(`tenant-enable-encryption-btn-${TENANT_ID}`).click();
    const sheet = page.getByTestId("tenant-enable-encryption-wizard");
    await sheet.getByTestId("tenant-enable-encryption-strategy").selectOption("shamir");
    const threshold = sheet.getByLabel("Threshold (M)");
    const total = sheet.getByLabel("Total shares (N)");
    const confirm = page.getByTestId("tenant-enable-encryption-confirm-confirm");
    await expect(threshold).toHaveAttribute("min", "2");

    const refused = [
      { m: "1", n: "5", says: "The threshold must be a whole number of at least 2." },
      { m: "2.5", n: "5", says: "The threshold must be a whole number of at least 2." },
      { m: "", n: "5", says: "The threshold must be a whole number of at least 2." },
      { m: "3", n: "2", says: "Total shares must be a whole number from the threshold to 255." },
      { m: "3", n: "5.5", says: "Total shares must be a whole number from the threshold to 255." },
      { m: "3", n: "256", says: "Total shares must be a whole number from the threshold to 255." },
    ];
    for (const { m, n, says } of refused) {
      await test.step(`${m === "" ? "no threshold" : m} of ${n}`, async () => {
        await threshold.fill(m);
        await total.fill(n);
        await total.press("Enter");
        const message = page.getByRole("status").filter({ hasText: says });
        await expect(message).toBeVisible();
        // A closed dialog stays in the document, so it is hidden, not absent.
        await expect(confirm).toBeHidden();
        // Several pairs share one message: each has to raise its own.
        await message.getByRole("button", { name: "Dismiss notification" }).click();
        await expect(message).toHaveCount(0);
      });
    }
    expect(sent).toEqual([]);

    // The smallest scheme the server builds goes through as numbers.
    await threshold.fill("2");
    await total.fill("2");
    await total.press("Enter");
    await confirm.click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ strategy: "shamir", shamir_threshold: 2, shamir_total: 2 });
  });
});
