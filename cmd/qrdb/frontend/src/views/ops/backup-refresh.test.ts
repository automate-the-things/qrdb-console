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
import type { BackupInfo, VerifyResult } from "@qrdb/sdk";
import { checkedAnother, refreshEffect, shownVerification } from "./backup-refresh.ts";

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

const valid: VerifyResult = {
  valid: true,
  checksumMatch: true,
  expectedChecksum: "sum-1",
  actualChecksum: "sum-1",
  errors: [],
};

/** A verification asked for in the first opening of a sheet that shows sum-1. */
const asked = { opening: 1, checksum: "sum-1", result: valid };

test("a verification shows in the opening that asked, for the version it verified", () => {
  const checked = { of: "shown", result: valid };
  assert.deepEqual(shownVerification(asked, 1, shown), checked);
  assert.deepEqual(shownVerification(asked, 1, { ...shown, status: "archived" }), checked);
  assert.equal(shownVerification(null, 1, shown), null);
  assert.equal(shownVerification(asked, 1, null), null);
});

test("a verification does not show when the same backup's sheet was opened again", () => {
  assert.equal(shownVerification(asked, 2, shown), null);
});

test("a verification does not show on another version of the backup", () => {
  assert.equal(shownVerification(asked, 1, { ...shown, checksum: "sum-2" }), null);
});

test("a verification asked for before the backup was read does not show on it", () => {
  assert.equal(shownVerification({ ...asked, checksum: undefined }, 1, shown), null);
});

test("a verification of a replaced backup is told as one of another version until that version is shown", () => {
  const result: VerifyResult = { ...valid, expectedChecksum: "sum-2", actualChecksum: "sum-2" };
  assert.equal(checkedAnother("sum-1", result), true);
  assert.deepEqual(shownVerification({ ...asked, result }, 1, shown), { of: "another", checksum: "sum-2" });
  // The sheet has read the backup again: the checked checksum is the shown one.
  assert.deepEqual(shownVerification({ ...asked, result }, 1, { ...shown, checksum: "sum-2" }), { of: "shown", result });
});

test("a verification that passed without naming a checksum is none of the shown one", () => {
  const result: VerifyResult = { ...valid, expectedChecksum: "" };
  assert.deepEqual(shownVerification({ ...asked, result }, 1, shown), { of: "another", checksum: "" });
});

test("a verification that failed before a checksum was known shows its failure", () => {
  const result: VerifyResult = { ...valid, valid: false, checksumMatch: false, expectedChecksum: "", errors: ["unreadable"] };
  assert.equal(checkedAnother("sum-1", result), false);
  assert.deepEqual(shownVerification({ ...asked, result }, 1, shown), { of: "shown", result });
});
