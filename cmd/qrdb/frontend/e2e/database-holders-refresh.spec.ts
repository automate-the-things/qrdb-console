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

// E2E: Refresh in a Shamir database's holders panel (DatabaseHoldersPanel)
// counts the holders enrolled from the page once, from the reloaded list.

import { test, expect, secondLaunchEmbeddedState } from "./fixtures/wails-mock.ts";
import type { MockState } from "./fixtures/wails-mock.ts";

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

test.describe("Admin - Database share holders, Refresh", () => {
  test.use({ mockState: emptyState });

  test("Initialize stays enabled when all holders are enrolled and the list is refreshed", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await page.locator('aside button[title="Databases"]').click();
    await page.locator("main").getByText("ledger", { exact: true }).click();

    const panel = page.getByTestId("db-holders-panel");
    const initialize = panel.getByTestId("db-holders-panel-initialize");
    await expect(initialize).toContainText("(0/3)", { timeout: LOAD_TIMEOUT });
    for (const [i, username] of ["alice", "bob", "carol"].entries()) {
      await panel.getByTestId(`officer-username-${i}`).fill(username);
      await panel.getByTestId(`officer-csr-${i}`).fill(CSR);
      await panel.getByTestId(`register-officer-btn-${i}`).click();
      await expect(panel.getByTestId(`officer-cert-${i}`)).toBeVisible({ timeout: LOAD_TIMEOUT });
    }
    await expect(initialize).toBeEnabled();

    await panel.getByTestId("db-holders-refresh").click();
    // The reloaded list holds all three; before Refresh it held none.
    await expect(panel.getByTestId("db-holders-table")).toContainText("carol", { timeout: LOAD_TIMEOUT });
    await expect(initialize).toBeEnabled();
  });
});
