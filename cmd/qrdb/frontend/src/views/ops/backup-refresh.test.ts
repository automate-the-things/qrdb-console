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
import { checkedAnother, readBackup, refreshEffect, shownVerification } from "./backup-refresh.ts";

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

/** A sheet's read whose answers the test gives by hand, beside a list it can replace. */
function heldRead(row?: BackupInfo): {
  list: { reads: number; row: BackupInfo | undefined };
  answers: ((info: BackupInfo) => void)[];
  sheet: { open: boolean };
  read: Promise<BackupInfo | null>;
} {
  const answers: ((info: BackupInfo) => void)[] = [];
  const list = { reads: 0, row };
  const sheet = { open: true };
  const get = (): Promise<BackupInfo> => new Promise((resolve) => answers.push(resolve));
  return { list, answers, sheet, read: readBackup(get, () => list, () => sheet.open) };
}

/** Lets the code that waits for an answer run. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const rewritten: BackupInfo = { ...shown, checksum: "sum-2" };

for (const [what, row] of [
  ["another version", rewritten],
  ["no such backup", undefined],
] as const) {
  test(`an answer older than a list that shows ${what} is not used: the backup is read again`, async () => {
    const { list, answers, read } = heldRead();
    Object.assign(list, { reads: 1, row });
    answers[0]?.(shown);
    await settle();
    assert.equal(answers.length, 2);
    answers[1]?.(rewritten);
    assert.equal(await read, rewritten);
  });
}

test("an answer that agrees with a list read meanwhile is used", async () => {
  const { list, answers, read } = heldRead();
  Object.assign(list, { reads: 1, row: { ...shown, metadata: {} } });
  answers[0]?.(shown);
  assert.equal(await read, shown);
  assert.equal(answers.length, 1);
});

test("an answer newer than the list is used", async () => {
  const { answers, read } = heldRead(shown);
  answers[0]?.(rewritten);
  assert.equal(await read, rewritten);
  assert.equal(answers.length, 1);
});

test("a sheet that was closed or asked again reads nothing more", async () => {
  const { list, answers, sheet, read } = heldRead();
  Object.assign(list, { reads: 1, row: rewritten });
  sheet.open = false;
  answers[0]?.(shown);
  assert.equal(await read, null);
  assert.equal(answers.length, 1);
});
