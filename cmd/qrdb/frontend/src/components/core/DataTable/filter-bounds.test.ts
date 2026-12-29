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

// Unit tests for the range and date filter popup's conversion between its
// fields and the filter it applies. No page has such a column today, so no
// browser spec can reach it.
// Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import {
  boundFromInput,
  dateFilterFromFields,
  fieldsFromDateFilter,
  fieldsFromRangeFilter,
  isOpenBound,
  rangeFilterFromFields,
} from "./filter-bounds.ts";

/** Whether `value` passes a range or date filter, as the table compares it. */
function passes<V extends number | Date>(filter: readonly V[] | undefined, value: V): boolean {
  assert.ok(filter !== undefined && filter.length === 2);
  return value >= filter[0]! && value <= filter[1]!;
}

test("a number range with one bound filters by that bound only", () => {
  const atLeast5 = rangeFilterFromFields("5", "");
  assert.equal(passes(atLeast5, 4), false);
  assert.equal(passes(atLeast5, 1e300), true);
  const atMost5 = rangeFilterFromFields("", "5");
  assert.equal(passes(atMost5, -1e300), true);
  assert.equal(passes(atMost5, 6), false);
});

test("an open number bound is an empty field when the popup opens again", () => {
  assert.deepEqual(fieldsFromRangeFilter(rangeFilterFromFields("5", "")!), ["5", ""]);
  assert.deepEqual(fieldsFromRangeFilter(rangeFilterFromFields("", "5")!), ["", "5"]);
});

test("a number field cleared to null leaves the other bound in force", () => {
  const atMost9 = rangeFilterFromFields(null, 9);
  assert.equal(passes(atMost9, -3), true);
  assert.equal(passes(atMost9, 10), false);
  const atLeast2 = rangeFilterFromFields(2, null);
  assert.equal(passes(atLeast2, 100), true);
  assert.equal(passes(atLeast2, 1), false);
});

test("a date range with one bound filters by that bound only", () => {
  const until2000 = dateFilterFromFields("", "2000-01-01T00:00");
  assert.equal(passes(until2000, new Date("1955-06-01T00:00")), true);
  assert.equal(passes(until2000, new Date("2001-01-01T00:00")), false);
  const from2000 = dateFilterFromFields("2000-01-01T00:00", "");
  assert.equal(passes(from2000, new Date("1999-01-01T00:00")), false);
  assert.equal(passes(from2000, new Date("2300-01-01T00:00")), true);
});

test("an open date bound is an empty field, and the other keeps its local time", () => {
  const zone = process.env["TZ"];
  process.env["TZ"] = "America/New_York";
  try {
    const field = "2026-03-01T10:30";
    assert.deepEqual(fieldsFromDateFilter(dateFilterFromFields(field, "")!), [field, ""]);
    assert.deepEqual(fieldsFromDateFilter(dateFilterFromFields("", field)!), ["", field]);
  } finally {
    if (zone === undefined) {
      delete process.env["TZ"];
    } else {
      process.env["TZ"] = zone;
    }
  }
});

test("no bound at all is no filter", () => {
  assert.equal(rangeFilterFromFields("", null), undefined);
  assert.equal(dateFilterFromFields("", ""), undefined);
});

test("an unfinished number keeps the last valid bound", () => {
  const unfinished = { value: "", validity: { badInput: true } };
  assert.equal(boundFromInput(unfinished, "5"), "5");
  assert.equal(boundFromInput({ value: "-", validity: { badInput: false } }, "5"), "5");
  assert.equal(boundFromInput({ value: "-3", validity: { badInput: false } }, "5"), "-3");
});

test("a field that is really empty opens the bound", () => {
  assert.equal(boundFromInput({ value: "", validity: { badInput: false } }, "5"), "");
});

test("zero is a bound, not an empty field", () => {
  assert.equal(isOpenBound(0), false);
  assert.equal(isOpenBound(null), true);
  assert.equal(isOpenBound(""), true);
});
