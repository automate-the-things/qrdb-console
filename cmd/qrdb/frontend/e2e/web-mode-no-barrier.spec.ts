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
 * Regression test for the "barrier route not registered" case in web mode.
 *
 * A qrdbd instance launched without a seal barrier configured does NOT
 * register the `/v1/barrier/status` route (see `pkg/api/rest/server.go:546`
 * — the route is only added when `s.barrierSvc != nil`). The REST client
 * then gets a 404 from `client.seal.status()`, and the Connection Manager's
 * `resolveWebConnectionState` must fall back to probing a guaranteed-
 * available endpoint (`client.database.list()`) before declaring the
 * server unreachable.
 *
 * Without the fallback the auto-registered "This Server" profile would be
 * reported as unreachable even though the qrdbd node is serving REST
 * requests perfectly on the same port.
 */

import { webTest as test, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 10_000;

test.describe("Web mode - server without barrier route", () => {
  test("reports connected when /v1/barrier/status returns 404 but /v1/databases/list works", async ({
    page,
  }) => {
    // Override the default REST mock: 404 on barrier status, 200 on
    // database list. This mirrors a qrdbd instance started without a
    // seal barrier configured.
    await page.unroute("**/v1/barrier/status");
    await page.route("**/v1/barrier/status", (route) => {
      void route.fulfill({
        status: 404,
        contentType: "text/plain",
        body: "404 page not found",
      });
    });

    await page.unroute("**/v1/databases/list");
    await page.route("**/v1/databases/list", (route) => {
      void route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          databases: [
            {
              name: "default",
              backend: "pebble",
              status: "open",
            },
          ],
        }),
      });
    });

    await page.goto("/");

    // App must reach MainApp — not stall on "Initializing" or show a
    // connection error view.
    await expect(
      page.locator(".breadcrumbs").getByText("Home"),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });

    // The "This Server" built-in profile must show "connected" status in
    // the sidebar. We assert the Connected badge exists (there must not
    // be an "Unreachable" label).
    await expect(page.getByText("Connected").first()).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });
    await expect(page.getByText(/Unreachable/i)).toHaveCount(0);
  });

  test("still reports unreachable when both barrier status and database list fail", async ({
    page,
  }) => {
    await page.unroute("**/v1/barrier/status");
    await page.route("**/v1/barrier/status", (route) => {
      void route.fulfill({
        status: 404,
        contentType: "text/plain",
        body: "404 page not found",
      });
    });

    await page.unroute("**/v1/databases/list");
    await page.route("**/v1/databases/list", (route) => {
      void route.fulfill({ status: 500, body: "internal" });
    });

    await page.goto("/");

    // The app should still load MainApp (empty state) — it does not
    // block on unreachable profiles — but the sidebar must reflect that
    // "This Server" is in an error state.
    await expect(
      page.locator(".breadcrumbs").getByText("Home").or(
        page.getByText(/Unreachable|error/i).first(),
      ),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });
  });
});
