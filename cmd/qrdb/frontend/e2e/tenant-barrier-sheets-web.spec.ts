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
    { strategy: "shamir", flags: " --threshold '2' --shares '3'" },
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
        `qrdb tenant barrier-init --id '${TENANT}' --strategy '${c.strategy}'${c.flags} --cert-file <cert> --key-file <key>`,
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
  test("a fractional Shamir threshold or share count cannot be sent", async ({ page }) => {
    await installTenants(page);
    await openInit(page, TENANT);
    await page.getByTestId("barrier-strategy-shamir").click();
    const submit = page.getByTestId("tenant-barrier-init-submit");
    await expect(submit).toBeEnabled();
    await page.locator("#barrier-threshold").fill("2.5");
    await expect(submit).toBeDisabled();
    await page.locator("#barrier-threshold").fill("2");
    await expect(submit).toBeEnabled();
    await page.locator("#barrier-shares").fill("3.5");
    await expect(submit).toBeDisabled();
  });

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

  test("a failed claim status read shows its error until a refresh succeeds", async ({ page }) => {
    // The two answers of a Shamir init: the split, then the same split keyed.
    const split = { threshold: 3, shareCount: 5, roster: "roster-1", unsealKeyCheck: "check-1" };
    let failure = "holders unavailable";
    await installTenants(page);
    await page.route("**/barrier/init/begin", (route) => json(route, 200, {}));
    await page.route("**/barrier/init/complete", (route) => json(route, 200, split));
    await page.route(`**/${TENANT}/**/officers`, (route) =>
      failure === ""
        ? json(route, 200, { officers: [{ username: "alice", role: "custodian", shareIndex: 1 }] })
        : json(route, 503, { error: failure }),
    );
    await openInit(page, TENANT);
    await page.getByTestId("barrier-strategy-shamir").click();
    await confirmInit(page);

    const result = page.getByTestId("tenant-shamir-result");
    const error = result.getByTestId("tenant-claims-error");
    const rows = result.getByTestId("tenant-officer-claim-status-table");
    const refresh = result.getByRole("button", { name: "Refresh" });

    // The first read failed: an error, not an empty list.
    await expect(error).toContainText("holders unavailable", { timeout: LOAD_TIMEOUT });
    await expect(result).not.toContainText("No officers registered yet.");
    await expect(rows).toHaveCount(0);

    failure = "";
    await refresh.click();
    await expect(rows).toContainText("alice");
    await expect(error).toHaveCount(0);

    // A later failure keeps the rows and says they are older.
    failure = "holders gone away";
    await refresh.click();
    await expect(error).toContainText("holders gone away");
    await expect(error).toContainText("from an earlier read");
    await expect(rows).toContainText("alice");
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

  test("a retry keeps the last error until a read succeeds, and another tenant does not show it", async ({ page }) => {
    const retry = hold();
    const other = hold();
    let reads = 0;
    await installTenants(page);
    await page.route(`**/v1/tenants/${TENANT}/barrier/status`, async (route) => {
      reads += 1;
      if (reads === 2) await retry.released;
      await json(route, 503, { error: `unavailable ${reads}` });
    });
    await page.route(`**/v1/tenants/${OTHER}/barrier/status`, async (route) => {
      await other.released;
      await json(route, 200, sealed(OTHER));
    });
    await page.goto(`/#/access/tenants?sheet=unseal-${TENANT}`);
    const alert = page.getByTestId("tenant-unseal-status-error");
    await expect(alert).toContainText("unavailable 1", { timeout: LOAD_TIMEOUT });

    await page.getByTestId("tenant-unseal-sheet").getByRole("button", { name: "Check again" }).click();
    await expect.poll(() => reads).toBe(2);
    await expect(alert).toContainText("unavailable 1");
    retry.release();
    await expect(alert).toContainText("unavailable 2", { timeout: LOAD_TIMEOUT });

    await showSheet(page, `unseal-${OTHER}`);
    await expect(page.getByRole("heading", { name: `Unseal Barrier — ${OTHER}` })).toBeVisible();
    await expect(alert).toHaveCount(0);
    other.release();
    await expect(page.getByTestId("tenant-unseal-passphrase")).toBeVisible({ timeout: LOAD_TIMEOUT });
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

test.describe("Tenant holders sheet over REST", () => {
  test("a late failure for one tenant says nothing about another's holders", async ({ page }) => {
    const first = hold();
    const second = hold();
    let reads = 0;
    await installTenants(page);
    await page.route(`**/${TENANT}/**/officers`, async (route) => {
      reads += 1;
      await first.released;
      await json(route, 503, { error: "unavailable" });
    });
    await page.route(`**/${OTHER}/**/officers`, async (route) => {
      reads += 1;
      await second.released;
      await json(route, 503, { error: "other unavailable" });
    });
    await page.goto(`/#/access/tenants?sheet=holders-${TENANT}`);
    await expect.poll(() => reads).toBe(1);
    await showSheet(page, `holders-${OTHER}`);
    await expect.poll(() => reads).toBe(2);

    const answered = page.waitForResponse((r) => r.url().includes(`/${TENANT}/`) && r.url().endsWith("/officers"));
    first.release();
    await (await answered).finished();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
    // The read for the shown tenant is still out: the sheet waits for it.
    const sheet = page.getByTestId("tenant-holders-panel");
    await expect(sheet.getByRole("status")).toContainText("Loading share holders");
    await expect(sheet).not.toContainText("No share holders enrolled.");
    await expect(page.getByTestId("tenant-holders-error")).toHaveCount(0);

    second.release();
    await expect(page.getByTestId("tenant-holders-error")).toContainText("other unavailable", { timeout: LOAD_TIMEOUT });
  });

  /** Lists no holders and holds back the answer to TENANT's rekey. */
  async function installHeldRekey(page: Page, status: number, body: unknown): Promise<{ asked: () => number; release: () => void }> {
    const held = hold();
    let asked = 0;
    await installTenants(page);
    await page.route("**/v1/tenants/*/**/officers", (route) => json(route, 200, { officers: [] }));
    await page.route(`**/${TENANT}/**/rekey/start`, async (route) => {
      asked += 1;
      await held.released;
      await json(route, status, body);
    });
    return { asked: () => asked, release: held.release };
  }

  const ROUND = { domain: "unseal", op: "rekey", required: 2, submitted: 0, expiresAt: "2026-01-02T00:00:00Z" };

  test("a round opened for one tenant is not shown beside another's command", async ({ page }) => {
    const rekey = await installHeldRekey(page, 200, ROUND);
    await page.goto(`/#/access/tenants?sheet=holders-${TENANT}`);
    const panel = page.getByTestId("rekey-panel");
    await panel.getByTestId("rekey-threshold").fill("4");
    await panel.getByTestId("start-rekey-btn").click();
    await expect.poll(rekey.asked).toBe(1);

    await showSheet(page, `holders-${OTHER}`);
    // The other tenant gets its own panel: nothing typed, nothing in flight.
    await expect(panel).toContainText(`--tenant-id '${OTHER}'`);
    await expect(panel.getByTestId("rekey-threshold")).toHaveValue("2");
    await expect(panel.getByTestId("start-rekey-btn")).toBeEnabled();

    rekey.release();
    await expect(page.getByText(`Tenant "${TENANT}": a rekey round is open, 2 holders must submit.`)).toBeVisible();
    await expect(page.getByTestId("open-round")).toHaveCount(0);
  });

  test("a refused round of a closed sheet names its tenant and is not shown on reopening", async ({ page }) => {
    const rekey = await installHeldRekey(page, 409, { error: "a round is already open" });
    await page.goto(`/#/access/tenants?sheet=holders-${TENANT}`);
    await page.getByTestId("start-rekey-btn").click();
    await expect.poll(rekey.asked).toBe(1);
    await showSheet(page, "");
    await expect(page.getByTestId("tenant-holders-panel")).toHaveCount(0);
    await showSheet(page, `holders-${TENANT}`);
    await expect(page.getByTestId("start-rekey-btn")).toBeEnabled();

    rekey.release();
    await expect(page.getByText(`Tenant "${TENANT}": `).filter({ hasText: "a round is already open" })).toBeVisible();
    await expect(page.getByTestId("open-round")).toHaveCount(0);
  });

  test("the open sheet shows the round it opened", async ({ page }) => {
    const rekey = await installHeldRekey(page, 200, ROUND);
    rekey.release();
    await page.goto(`/#/access/tenants?sheet=holders-${TENANT}`);
    await page.getByTestId("start-rekey-btn").click();
    await expect(page.getByTestId("open-round")).toContainText("0 of 2 submissions");
  });
});

test.describe("Tenant enable-encryption sheet over REST - late answers", () => {
  /** Two of the sheet's 1.5 s poll intervals. */
  const TWO_POLLS_MS = 3_200;

  interface EncryptionMock {
    /** Status reads per tenant. */
    readonly reads: Record<string, number>;
    /** Tenants whose enable request arrived. */
    readonly enables: string[];
    /** Holds one tenant's enable answer back. */
    readonly enableHeld: Map<string, Promise<void>>;
    /** Holds one tenant's status answer back. */
    readonly statusHeld: Map<string, Promise<void>>;
    /** The strategy each tenant's status reports; "none" when absent. */
    readonly strategies: Record<string, string>;
  }

  async function installEncryption(page: Page): Promise<EncryptionMock> {
    const mock: EncryptionMock = {
      reads: { [TENANT]: 0, [OTHER]: 0 },
      enables: [],
      enableHeld: new Map(),
      statusHeld: new Map(),
      strategies: {},
    };
    await installTenants(page);
    for (const tenant of [TENANT, OTHER]) {
      await page.route(`**/v1/tenants/${tenant}/barrier/status`, async (route) => {
        mock.reads[tenant] = (mock.reads[tenant] ?? 0) + 1;
        await mock.statusHeld.get(tenant);
        await json(route, 200, {
          tenant_id: tenant,
          sealed: false,
          initialized: true,
          strategy: mock.strategies[tenant] ?? "none",
          hardware_backed: false,
        });
      });
    }
    await page.route("**/v1/barrier/enable-encryption", async (route) => {
      const tenant = (route.request().postDataJSON() as { tenant_id: string }).tenant_id;
      mock.enables.push(tenant);
      await mock.enableHeld.get(tenant);
      await json(route, 200, { status: "migration_started", scope: "tenant" });
    });
    // The poll runs on the page's clock, so the tests step it, not wait for it.
    await page.clock.install();
    await page.goto(`/#/access/tenants?sheet=enable-encryption-${TENANT}`);
    await expect(page.getByTestId("tenant-enable-encryption-submit")).toBeVisible({ timeout: LOAD_TIMEOUT });
    return mock;
  }

  async function submit(page: Page): Promise<void> {
    await page.getByTestId("tenant-enable-encryption-passphrase").fill(PASSPHRASE);
    await page.getByTestId("tenant-enable-encryption-submit").click();
  }

  async function submitAndConfirm(page: Page): Promise<void> {
    await submit(page);
    await page.getByTestId("tenant-enable-encryption-confirm-confirm").click();
  }

  async function showOther(page: Page): Promise<void> {
    await showSheet(page, `enable-encryption-${OTHER}`);
    await expect(
      page.getByTestId("tenant-enable-encryption-wizard").getByRole("heading", { name: `Enable Encryption — ${OTHER}` }),
    ).toBeVisible();
  }

  async function expectStartedToast(page: Page, tenant: string): Promise<void> {
    await expect(
      page.locator(".toast .alert").filter({ hasText: `Encryption migration started for tenant "${tenant}"` }),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });
  }

  test("a late reply starts no poll in another tenant's sheet", async ({ page }) => {
    const mock = await installEncryption(page);
    const held = hold();
    mock.enableHeld.set(TENANT, held.released);
    await submitAndConfirm(page);
    await expect.poll(() => mock.enables).toEqual([TENANT]);
    await showOther(page);

    held.release();
    await expectStartedToast(page, TENANT);
    await expect(page.getByTestId("tenant-enable-encryption-passphrase")).toBeVisible();
    await expect(page.getByTestId("tenant-enable-encryption-progress")).toHaveCount(0);
    await page.clock.runFor(TWO_POLLS_MS);
    await expect(page.getByTestId("tenant-enable-encryption-passphrase")).toBeVisible();
    expect(mock.reads[TENANT]).toBe(0);
  });

  test("a late reply starts no poll once the sheet is closed", async ({ page }) => {
    const mock = await installEncryption(page);
    const held = hold();
    mock.enableHeld.set(TENANT, held.released);
    await submitAndConfirm(page);
    await expect.poll(() => mock.enables).toEqual([TENANT]);
    await showSheet(page, "");
    await expect(page.getByTestId("tenant-enable-encryption-wizard")).toHaveCount(0);
    await expect(page.getByTestId("tenant-enable-encryption-confirm")).not.toBeVisible();

    held.release();
    await expectStartedToast(page, TENANT);
    await page.clock.runFor(TWO_POLLS_MS);
    // A round trip through the page, so a read the poll sent has arrived.
    await page.evaluate(() => fetch("/health"));
    expect(mock.reads[TENANT]).toBe(0);
  });

  test("a status answer in flight for one tenant does not complete another", async ({ page }) => {
    const mock = await installEncryption(page);
    const held = hold();
    mock.statusHeld.set(TENANT, held.released);
    mock.strategies[TENANT] = "passphrase";
    await submitAndConfirm(page);
    const progress = page.getByTestId("tenant-enable-encryption-progress");
    await expect(progress).toBeVisible({ timeout: LOAD_TIMEOUT });
    await page.clock.runFor(1_600);
    await expect.poll(() => mock.reads[TENANT]).toBeGreaterThan(0);

    await showOther(page);
    await submitAndConfirm(page);
    await expect(progress).toBeVisible({ timeout: LOAD_TIMEOUT });

    const answered = page.waitForResponse((r) => r.url().includes(`/${TENANT}/barrier/status`));
    held.release();
    await (await answered).finished();
    // The other tenant's own poll goes on, and reports "none".
    const before = mock.reads[OTHER] ?? 0;
    await page.clock.runFor(TWO_POLLS_MS);
    await expect.poll(() => mock.reads[OTHER]).toBeGreaterThan(before);
    await expect(progress).toBeVisible();
    await expect(page.getByTestId("tenant-enable-encryption-success")).toHaveCount(0);
  });

  test("a late reply leaves another tenant's confirm dialog open", async ({ page }) => {
    const mock = await installEncryption(page);
    const held = hold();
    mock.enableHeld.set(TENANT, held.released);
    await submitAndConfirm(page);
    await expect.poll(() => mock.enables).toEqual([TENANT]);

    await showOther(page);
    await submit(page);
    const confirm = page.getByTestId("tenant-enable-encryption-confirm");
    await expect(confirm).toBeVisible();

    held.release();
    await expectStartedToast(page, TENANT);
    await expect(confirm).toBeVisible();
    await page.getByTestId("tenant-enable-encryption-confirm-confirm").click();
    await expect.poll(() => mock.enables).toEqual([TENANT, OTHER]);
  });
});
