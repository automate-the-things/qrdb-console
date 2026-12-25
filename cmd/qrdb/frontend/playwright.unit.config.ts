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
 * Playwright configuration for the unit tier (`npm test`, `make test`): the
 * src/**\/*.test.ts files, plain TypeScript run in Node with no browser and no
 * server. Playwright's runner compiles TypeScript itself, so the tier needs no
 * TypeScript loader and runs on the pinned Node (scripts/tool-pins.sh).
 */

import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./src",
  testMatch: "**/*.test.ts",
  fullyParallel: true,
  forbidOnly: !!process.env["CI"],
  retries: 0,
  reporter: [["list"]],
});
