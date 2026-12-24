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
 * Settings real-backend spec.
 *
 * Theme toggle persistence is purely client-side (localStorage) so it cannot
 * be tested against a live daemon at the API level. Instead this spec:
 *   1. Validates the /health endpoint round-trips as a pre-condition check.
 *   2. Documents that theme persistence is covered by the mocked GUI suite.
 *
 * Any server-side settings endpoints (none exist currently) would be added
 * here when they are introduced.
 */

import { test, expect } from "./fixtures/daemon.ts";
import { ApiClient } from "./fixtures/api.ts";

test.describe("Settings (real backend)", () => {
  test("daemon health is reachable — pre-condition for GUI settings", async ({
    request,
    daemon,
  }) => {
    const api = new ApiClient(request, daemon.adminUrl);
    const health = await api.get<{ status: string }>("/health");
    expect(health.status).toBe("ok");
  });

  test("GET /capabilities lists available features", async ({
    request,
    daemon,
  }) => {
    const api = new ApiClient(request, daemon.adminUrl);
    const caps = await api.get<Record<string, boolean>>("/capabilities");

    // kv must always be present
    expect(typeof caps["kv"]).toBe("boolean");
  });
});
