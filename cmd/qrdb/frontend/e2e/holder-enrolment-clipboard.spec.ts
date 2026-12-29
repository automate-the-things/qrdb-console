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

// E2E: copying an enrolled holder's certificate (HolderEnrolmentForms) when
// the browser refuses the clipboard, or offers none, as on a plain HTTP page.

import { test, expect, secondLaunchEmbeddedState } from "./fixtures/wails-mock.ts";
import type { MockState } from "./fixtures/wails-mock.ts";
import type { Locator, Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;
const CSR = "-----BEGIN CERTIFICATE REQUEST-----\nmock-csr\n-----END CERTIFICATE REQUEST-----";

/** "ledger": a 2-of-3 Shamir database with no holder enrolled. */
const emptyState: MockState = {
  ...secondLaunchEmbeddedState,
  databases: [
    {
      name: "ledger",
      backend: "file",
      status: "open",
      data_dir: "/var/lib/qrdb/ledger",
      barrier: { enabled: true, mode: "shamir", sharesRequired: 2, sharesTotal: 3 },
    },
  ],
  databaseOfficers: { ledger: [] },
};

/** Opens the holders panel of "ledger" and enrols its first holder. */
async function enrolFirstHolder(page: Page): Promise<Locator> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.locator('aside button[title="Databases"]').click();
  await page.locator("main").getByText("ledger", { exact: true }).click();
  const panel = page.getByTestId("db-holders-panel");
  await panel.getByTestId("officer-username-0").fill("alice");
  await panel.getByTestId("officer-csr-0").fill(CSR);
  await panel.getByTestId("register-officer-btn-0").click();
  await expect(panel.getByTestId("officer-cert-0")).toBeVisible({ timeout: LOAD_TIMEOUT });
  return panel;
}

async function expectCopyRefused(panel: Locator): Promise<void> {
  await panel.getByTestId("copy-cert-btn-0").click();
  await expect(panel.getByTestId("officer-error-0")).toContainText("Could not copy automatically");
  await expect(panel.getByTestId("copy-cert-btn-0")).toHaveText("Copy");
}

test.describe("Holder enrolment - copying the certificate", () => {
  test.use({ mockState: emptyState });

  test("says so when the browser refuses the clipboard", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError")) },
      });
    });
    await expectCopyRefused(await enrolFirstHolder(page));
  });

  test("says so when the page has no clipboard", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    });
    await expectCopyRefused(await enrolFirstHolder(page));
  });
});
