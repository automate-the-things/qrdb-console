// Copyright 2026 Jeremy Hahn
// SPDX-License-Identifier: Apache-2.0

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
