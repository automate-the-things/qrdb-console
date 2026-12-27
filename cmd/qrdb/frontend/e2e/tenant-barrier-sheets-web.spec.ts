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
 * Tenant barrier sheets over REST (web mode): what a browser user meets when
 * the server asks for a proof the browser cannot give, when a read fails, and
 * when an answer arrives after the sheet moved to another tenant.
 */

import type { Page, Route } from "@playwright/test";
import { webTest as test, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 10_000;
const TENANT = "acme";
const OTHER = "globex";
const PASSPHRASE = "correct-horse-battery";

function json(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

async function installTenants(page: Page): Promise<void> {
  const tenants = [TENANT, OTHER].map((id) => ({
    id,
    name: id,
    isolation_type: "barrier",
    status: "active",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  }));
  await page.route("**/v1/tenants/list", (route) => json(route, 200, { tenants, total: tenants.length }));
  await page.route("**/v1/tenants/deleted/list**", (route) => json(route, 200, { tombstones: [] }));
}

/** An answer the test holds back until it calls `release`. */
function hold(): { released: Promise<void>; release: () => void } {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { released, release };
}

/** Moves to another sheet by the hash, as Back does: the page is not reloaded. */
async function showSheet(page: Page, sheet: string): Promise<void> {
  await page.evaluate((s) => {
    window.location.hash = s === "" ? "#/access/tenants" : `#/access/tenants?sheet=${s}`;
  }, sheet);
}

async function openInit(page: Page, tenant: string): Promise<void> {
  await page.goto(`/#/access/tenants?sheet=barrier-init-${tenant}`);
  await expect(page.getByTestId("tenant-barrier-init-sheet")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function fillPassphrase(page: Page): Promise<void> {
  await page.locator("#barrier-passphrase").fill(PASSPHRASE);
  await page.locator("#barrier-passphrase-confirm").fill(PASSPHRASE);
}

async function confirmInit(page: Page): Promise<void> {
  await page.getByTestId("tenant-barrier-init-submit").click();
  await page.getByTestId("tenant-barrier-init-confirm-confirm").click();
}

test.describe("Tenant barrier init over REST - authentication on", () => {
  /** Answers begin with a nonce to sign; returns the count of complete requests. */
  async function installSignedInit(page: Page): Promise<() => number> {
    let completes = 0;
    await installTenants(page);
    await page.route("**/barrier/init/begin", (route) =>
      json(route, 200, { nonce: "bm9uY2U=", expires: Math.floor(Date.now() / 1000) + 60 }),
    );
    await page.route("**/barrier/init/complete", (route) => {
      completes += 1;
      return route.fulfill({ status: 204, body: "" });
    });
    return () => completes;
  }

  const cases = [
    { strategy: "none", flags: "" },
    { strategy: "passphrase", flags: " --passphrase <passphrase>" },
    { strategy: "shamir", flags: " --threshold 2 --shares 3" },
  ] as const;

  for (const c of cases) {
    test(`the ${c.strategy} strategy names the command to run instead`, async ({ page }) => {
      const completes = await installSignedInit(page);
      await openInit(page, TENANT);
      await page.getByTestId(`barrier-strategy-${c.strategy}`).click();
      if (c.strategy === "passphrase") await fillPassphrase(page);
      if (c.strategy === "shamir") {
        await page.locator("#barrier-threshold").fill("2");
        await page.locator("#barrier-shares").fill("3");
      }
      await confirmInit(page);

      const alert = page.getByTestId("tenant-barrier-init-unsigned");
      await expect(alert).toContainText("This browser cannot initialize the barrier", { timeout: LOAD_TIMEOUT });
      await expect(alert).toContainText("authentication on");
      await expect(alert).toContainText("certificate and key");
      await expect(page.getByTestId("tenant-barrier-init-command")).toHaveText(
        `qrdb tenant barrier-init --id ${TENANT} --strategy ${c.strategy}${c.flags} --cert-file <cert> --key-file <key>`,
      );
      if (c.strategy === "shamir") {
        await expect(alert).toContainText("--officers");
        await expect(alert).toContainText("--custodians");
      }
      await expect(page.locator(".toast .alert")).toHaveCount(0);
      await expect(alert).toBeVisible();
      await expect(page.getByTestId("tenant-barrier-init-sheet")).toBeVisible();
      expect(completes()).toBe(0);

      if (c.strategy === "passphrase") {
        await expect(alert).not.toContainText(PASSPHRASE);
        await expect(page.locator("#barrier-passphrase")).toHaveValue("");
        await expect(page.locator("#barrier-passphrase-confirm")).toHaveValue("");
        // The command names the refused strategy, so another choice drops it.
        await page.getByTestId("barrier-strategy-none").click();
        await expect(alert).toHaveCount(0);
      }
    });
  }
});

test.describe("Tenant barrier init over REST - authentication off", () => {
  test("the passphrase form initializes the barrier and closes", async ({ page }) => {
    await installTenants(page);
    await page.route("**/barrier/init/begin", (route) => json(route, 200, {}));
    await page.route("**/barrier/init/complete", (route) => route.fulfill({ status: 204, body: "" }));
    await openInit(page, TENANT);
    await fillPassphrase(page);
    await confirmInit(page);

    await expect(page.locator(".toast .alert")).toContainText(`Barrier initialized for tenant "${TENANT}"`, {
      timeout: LOAD_TIMEOUT,
    });
    await expect(page.getByTestId("tenant-barrier-init-sheet")).toHaveCount(0);
  });

  test("a late reply for one tenant leaves another tenant's sheet open", async ({ page }) => {
    const held = hold();
    let completes = 0;
    await installTenants(page);
    await page.route("**/barrier/init/begin", (route) => json(route, 200, {}));
    await page.route("**/barrier/init/complete", async (route) => {
      completes += 1;
      await held.released;
      await route.fulfill({ status: 204, body: "" });
    });
    await openInit(page, TENANT);
    await fillPassphrase(page);
    await confirmInit(page);
    await expect.poll(() => completes).toBe(1);

    await showSheet(page, `barrier-init-${OTHER}`);
    const sheet = page.getByTestId("tenant-barrier-init-sheet");
    await expect(sheet.getByRole("heading", { name: `Initialize Barrier — ${OTHER}` })).toBeVisible();
    await fillPassphrase(page);
    await page.getByTestId("tenant-barrier-init-submit").click();
    const confirm = page.getByTestId("tenant-barrier-init-confirm");
    await expect(confirm).toBeVisible();

    held.release();
    await expect(page.locator(".toast .alert")).toContainText(`tenant "${TENANT}"`, { timeout: LOAD_TIMEOUT });
    await expect(confirm).toBeVisible();
    await expect(sheet).toBeVisible();
  });
});

test.describe("Tenant unseal sheet over REST", () => {
  const sealed = (tenant: string): Record<string, unknown> => ({
    tenant_id: tenant,
    sealed: true,
    initialized: true,
    strategy: "passphrase",
    hardware_backed: false,
  });

  test("a failed status read shows its error and Check again, not a passphrase form", async ({ page }) => {
    let isAvailable = false;
    await installTenants(page);
    await page.route(`**/v1/tenants/${TENANT}/barrier/status`, (route) =>
      isAvailable ? json(route, 200, sealed(TENANT)) : json(route, 503, { error: "unavailable" }),
    );
    await page.goto(`/#/access/tenants?sheet=unseal-${TENANT}`);

    const alert = page.getByTestId("tenant-unseal-status-error");
    await expect(alert).toContainText("unavailable", { timeout: LOAD_TIMEOUT });
    await expect(page.locator(".toast .alert")).toHaveCount(0, { timeout: LOAD_TIMEOUT });
    await expect(alert).toBeVisible();
    await expect(page.getByTestId("tenant-unseal-passphrase")).toHaveCount(0);

    isAvailable = true;
    await page.getByTestId("tenant-unseal-sheet").getByRole("button", { name: "Check again" }).click();
    await expect(page.getByTestId("tenant-unseal-passphrase")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(alert).toHaveCount(0);
  });

  test("a failed read after a failed unseal keeps the form and shows the error", async ({ page }) => {
    let isAvailable = true;
    await installTenants(page);
    await page.route(`**/v1/tenants/${TENANT}/barrier/status`, (route) =>
      isAvailable ? json(route, 200, sealed(TENANT)) : json(route, 503, { error: "status unavailable" }),
    );
    await page.route(`**/v1/tenants/${TENANT}/barrier/unseal`, (route) => {
      isAvailable = false;
      return json(route, 403, { error: "invalid credentials" });
    });
    await page.goto(`/#/access/tenants?sheet=unseal-${TENANT}`);
    await page.getByTestId("tenant-unseal-passphrase").fill("wrong");
    await page.getByTestId("tenant-unseal-submit").click();

    await expect(page.getByTestId("tenant-unseal-status-error")).toContainText("status unavailable", {
      timeout: LOAD_TIMEOUT,
    });
    await expect(page.getByTestId("tenant-unseal-passphrase")).toBeVisible();
  });

  test("a late status answer for one tenant shows no form for another", async ({ page }) => {
    const first = hold();
    const second = hold();
    let reads = 0;
    await installTenants(page);
    for (const [tenant, held] of [[TENANT, first], [OTHER, second]] as const) {
      await page.route(`**/v1/tenants/${tenant}/barrier/status`, async (route) => {
        reads += 1;
        await held.released;
        await json(route, 200, sealed(tenant));
      });
    }
    await page.goto(`/#/access/tenants?sheet=unseal-${TENANT}`);
    await expect.poll(() => reads).toBe(1);
    await showSheet(page, `unseal-${OTHER}`);
    await expect.poll(() => reads).toBe(2);

    const answered = page.waitForResponse((r) => r.url().includes(`/${TENANT}/barrier/status`));
    first.release();
    await (await answered).finished();
    const sheet = page.getByTestId("tenant-unseal-sheet");
    // The read for the shown tenant is still out: the sheet waits for it.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
    await expect(sheet.getByRole("status")).toContainText("Reading the barrier status");
    await expect(page.getByTestId("tenant-unseal-passphrase")).toHaveCount(0);

    second.release();
    await expect(page.getByTestId("tenant-unseal-passphrase")).toBeVisible({ timeout: LOAD_TIMEOUT });
  });

  test("a late unseal of one tenant leaves another tenant's sheet open", async ({ page }) => {
    const held = hold();
    let unseals = 0;
    await installTenants(page);
    await page.route("**/v1/tenants/*/barrier/status", (route) =>
      json(route, 200, sealed(route.request().url().includes(OTHER) ? OTHER : TENANT)),
    );
    await page.route(`**/v1/tenants/${TENANT}/barrier/unseal`, async (route) => {
      unseals += 1;
      await held.released;
      await json(route, 200, { ...sealed(TENANT), sealed: false });
    });
    await page.goto(`/#/access/tenants?sheet=unseal-${TENANT}`);
    await page.getByTestId("tenant-unseal-passphrase").fill(PASSPHRASE);
    await page.getByTestId("tenant-unseal-submit").click();
    await expect.poll(() => unseals).toBe(1);
    await showSheet(page, `unseal-${OTHER}`);
    const sheet = page.getByTestId("tenant-unseal-sheet");
    await expect(sheet.getByRole("heading", { name: `Unseal Barrier — ${OTHER}` })).toBeVisible();
    await page.getByTestId("tenant-unseal-passphrase").fill("other-passphrase");

    held.release();
    await expect(page.locator(".toast .alert")).toContainText(`Tenant "${TENANT}" barrier unsealed`, {
      timeout: LOAD_TIMEOUT,
    });
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId("tenant-unseal-passphrase")).toHaveValue("other-passphrase");
  });
});
