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

// Unit tests for what the tenant barrier sheets share.
// Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import {
  barrierInitCommand,
  barrierInitProblem,
  officerClaimCommand,
  parseBarrierSheet,
  quorumSubmitCommand,
  shamirProblem,
} from "./tenant-sheets.ts";

const BAD_THRESHOLD = "The threshold must be a whole number of at least 2.";
const BAD_TOTAL = "Total shares must be a whole number from the threshold to 255.";

test("shamirProblem refuses a threshold that is not a whole number of at least 2", () => {
  for (const threshold of ["1", "0", "-2", "2.5", "", "abc", 1, 2.5]) {
    assert.equal(shamirProblem(threshold, "5"), BAD_THRESHOLD, `threshold ${threshold}`);
  }
});

test("shamirProblem refuses a share count outside the threshold and the server's maximum", () => {
  for (const total of ["2", "5.5", "", "256", 2, 256]) {
    assert.equal(shamirProblem("3", total), BAD_TOTAL, `total ${total}`);
  }
});

test("shamirProblem accepts the smallest and the largest scheme", () => {
  assert.equal(shamirProblem("2", "2"), "");
  assert.equal(shamirProblem("255", "255"), "");
  assert.equal(shamirProblem(3, 5), "");
});

test("parseBarrierSheet names the sheet and its tenant", () => {
  assert.deepEqual(parseBarrierSheet("unseal-acme-1"), { kind: "unseal", tenantId: "acme-1" });
  assert.deepEqual(parseBarrierSheet("barrier-init-acme"), { kind: "barrier-init", tenantId: "acme" });
  assert.deepEqual(parseBarrierSheet("enable-encryption-Acme_2"), {
    kind: "enable-encryption",
    tenantId: "Acme_2",
  });
});

test("parseBarrierSheet opens no sheet without a valid tenant ID", () => {
  for (const sheet of ["", "holders", "holders-", "holders- ", "unseal- acme", "unseal-acme\n", "other-acme"]) {
    assert.equal(parseBarrierSheet(sheet), null, JSON.stringify(sheet));
  }
});

const ODD_ID = "a'b; $(c) \"d\"";
const ODD_ARG = `'a'\\''b; $(c) "d"'`;

test("the quorum commands print the tenant as one quoted argument", () => {
  for (const op of ["seal", "unseal", "rekey"] as const) {
    assert.equal(
      quorumSubmitCommand(op, "acme"),
      `qrdb tenant barrier-quorum submit --op ${op} --tenant-id 'acme' --username <holder> --envelope <envelope-file> --key <key-file>`,
    );
    assert.ok(quorumSubmitCommand(op, ODD_ID).includes(` --tenant-id ${ODD_ARG} --username `));
  }
});

test("the holder claim command prints the tenant as one quoted argument", () => {
  assert.equal(officerClaimCommand("acme"), "qrdb tenant barrier-officer claim --tenant-id 'acme'");
  assert.equal(officerClaimCommand(ODD_ID), `qrdb tenant barrier-officer claim --tenant-id ${ODD_ARG}`);
});

test("the init command quotes every value and never prints the passphrase", () => {
  const end = " --cert-file <cert> --key-file <key>";
  assert.equal(
    barrierInitCommand({ tenantId: ODD_ID, strategy: "none", threshold: 0, shares: 0 }),
    `qrdb tenant barrier-init --id ${ODD_ARG} --strategy 'none'${end}`,
  );
  assert.equal(
    barrierInitCommand({ tenantId: "acme", strategy: "shamir", threshold: 3, shares: 5 }),
    `qrdb tenant barrier-init --id 'acme' --strategy 'shamir' --threshold '3' --shares '5'${end}`,
  );
  assert.equal(
    barrierInitCommand({ tenantId: "acme", strategy: "passphrase", threshold: 0, shares: 0, passphrase: "s3cret-word" }),
    `qrdb tenant barrier-init --id 'acme' --strategy 'passphrase' --passphrase <passphrase>${end}`,
  );
});

test("the init form takes only a Shamir scheme of whole numbers the server can build", () => {
  const form = { strategy: "shamir", passphrase: "", confirm: "" } as const;
  assert.equal(barrierInitProblem({ ...form, threshold: "2.5", shares: "5" }), BAD_THRESHOLD);
  assert.equal(barrierInitProblem({ ...form, threshold: "1", shares: "5" }), BAD_THRESHOLD);
  assert.equal(barrierInitProblem({ ...form, threshold: "2", shares: "2.5" }), BAD_TOTAL);
  assert.equal(barrierInitProblem({ ...form, threshold: "3", shares: "256" }), BAD_TOTAL);
  assert.equal(barrierInitProblem({ ...form, threshold: "3", shares: "5" }), "");
});

test("the init form asks for a passphrase of 8 characters, typed twice", () => {
  const form = { strategy: "passphrase", threshold: "", shares: "" } as const;
  assert.equal(
    barrierInitProblem({ ...form, passphrase: "short", confirm: "short" }),
    "Passphrase must be at least 8 characters.",
  );
  assert.equal(barrierInitProblem({ ...form, passphrase: "long-enough", confirm: "other" }), "Passphrases do not match.");
  assert.equal(barrierInitProblem({ ...form, passphrase: "long-enough", confirm: "long-enough" }), "");
  assert.equal(barrierInitProblem({ ...form, strategy: "none", passphrase: "", confirm: "" }), "");
});
