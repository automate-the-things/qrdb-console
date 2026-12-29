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

// Unit tests for what a list refresh does to the open backup sheet.
// Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import type { BackupInfo } from "@qrdb/sdk";
import { refreshEffect } from "./backup-refresh.ts";

const shown: BackupInfo = {
  id: "b-a",
  timestamp: "2026-12-01T00:00:00Z",
  size: 2048,
  shardCount: 3,
  status: "completed",
  checksum: "sum-1",
  destination: "/var/backups/b-a",
  compression: "zstd",
  encryption: "aes256",
  metadata: { note: "nightly" },
  durationMs: 1200,
  errorMessage: "",
};

test("an unchanged row leaves the sheet alone, also when the list carries less detail", () => {
  assert.equal(refreshEffect(shown, { ...shown, metadata: {} }), "same");
});

test("another status or size reads the backup again", () => {
  assert.equal(refreshEffect(shown, { ...shown, status: "failed" }), "changed");
  assert.equal(refreshEffect(shown, { ...shown, size: 4096 }), "changed");
});

test("a backup that is gone or has another checksum is replaced", () => {
  assert.equal(refreshEffect(shown, undefined), "replaced");
  assert.equal(refreshEffect(shown, { ...shown, checksum: "sum-2" }), "replaced");
});

test("a backup that could not be read is read again", () => {
  assert.equal(refreshEffect(null, shown), "replaced");
});
