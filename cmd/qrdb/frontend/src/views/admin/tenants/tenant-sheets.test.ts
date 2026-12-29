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
import { shamirProblem } from "./tenant-sheets.ts";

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
