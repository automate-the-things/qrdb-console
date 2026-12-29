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
 * Tenant barrier sheets: the commands they print are complete, a failed
 * holder read is shown as a failure, and the Shamir form refuses a threshold
 * the server refuses.
 */

import {
  test,
  expect,
  secondLaunchEmbeddedState,
  injectError,
  clearError,
} from "./fixtures/wails-mock.ts";
import type { MockState } from "./fixtures/wails-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;
const AUTH_FLAGS = ["--cert-file <cert> --key-file <key>", "--server <url> --ca-file <ca-cert>"];
const HOLDER_FLAGS =
  "--tenant-id 'default' --username <holder> --envelope <envelope-file> --key <key-file>";

function shamirState(sealed: boolean): MockState {
  return {
    ...secondLaunchEmbeddedState,
    tenantBarriers: {
      default: {
        sealed,
        initialized: true,
        strategy: "shamir",
        shamir_threshold: 2,
        shamir_total: 3,
      },
    },
    tenantOfficers: {
      default: [
        {
          username: "tina",
          role: "so",
          cert_thumbprint: "0a0b",
          share_index: 1,
          designated: "mtls",
          factors: ["mtls"],
          encryption_kem: "dhkem-p256",
          enrolled_at: "2026-01-01T00:00:00Z",
          claimed_at: "2026-01-02T00:00:00Z",
          share_pending: false,
        },
      ],
    },
  };
}

/** The sheet says which options a server with authentication needs. */
async function expectAuthNote(page: Page, sheet: string): Promise<void> {
  const note = page.getByTestId(sheet).getByTestId("quorum-submit-auth-note");
  for (const flags of AUTH_FLAGS) await expect(note).toContainText(flags);
}

async function openTenants(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
  await page.locator("aside").getByText("Tenants").click();
  await expect(page.getByTestId("tenant-holders-btn-default")).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
}

test.describe("Tenant barrier sheets - sealed Shamir barrier", () => {
  test.use({ mockState: shamirState(true) });

  test("the unseal note prints a complete quorum command", async ({ page }) => {
    await openTenants(page);
    await page.getByTestId("tenant-unseal-btn-default").click();
    await expect(page.getByTestId("tenant-unseal-quorum")).toContainText(
      `qrdb tenant barrier-quorum submit --op unseal ${HOLDER_FLAGS}`,
      { timeout: LOAD_TIMEOUT },
    );
    await expectAuthNote(page, "tenant-unseal-sheet");
  });
});

test.describe("Tenant barrier sheets - share holders", () => {
  test.use({ mockState: shamirState(false) });

  test("the rekey panel prints a complete quorum command", async ({ page }) => {
    await openTenants(page);
    await page.getByTestId("tenant-holders-btn-default").click();
    await expect(page.getByTestId("rekey-panel")).toContainText(
      `qrdb tenant barrier-quorum submit --op rekey ${HOLDER_FLAGS}`,
      { timeout: LOAD_TIMEOUT },
    );
    await expectAuthNote(page, "tenant-holders-panel");
  });

  test("a failed holder read stays in view and never reads as no holders", async ({ page }) => {
    await openTenants(page);
    await injectError(page, "OfficerBinding.ListHolders", "holder list unavailable");
    await page.getByTestId("tenant-holders-btn-default").click();

    const sheet = page.getByTestId("tenant-holders-panel");
    const alert = page.getByTestId("tenant-holders-error");
    await expect(alert).toContainText("holder list unavailable", { timeout: LOAD_TIMEOUT });
    await expect(page.locator(".toast .alert")).toHaveCount(0, { timeout: LOAD_TIMEOUT });
    await expect(alert).toBeVisible();
    await expect(sheet).not.toContainText("No share holders enrolled.");

    await clearError(page, "OfficerBinding.ListHolders");
    await sheet.getByRole("button", { name: "Refresh share holders" }).click();
    await expect(page.getByTestId("tenant-holders-table")).toContainText("tina", {
      timeout: LOAD_TIMEOUT,
    });
    await expect(alert).toHaveCount(0);
  });
});

test.describe("Tenant barrier sheets - Shamir threshold", () => {
  test.use({ mockState: secondLaunchEmbeddedState });

  test("a threshold below 2 cannot be submitted", async ({ page }) => {
    await page.goto("/#/access/tenants?sheet=barrier-init-default");
    await page.getByTestId("barrier-strategy-shamir").click();
    const threshold = page.locator("#barrier-threshold");
    const shares = page.locator("#barrier-shares");
    const submit = page.getByTestId("tenant-barrier-init-submit");
    await expect(threshold).toHaveAttribute("min", "2");
    await expect(shares).toHaveAttribute("min", "2");

    await shares.fill("3");
    await threshold.fill("1");
    await expect(submit).toBeDisabled();
    await threshold.fill("2");
    await expect(submit).toBeEnabled();
  });
});
