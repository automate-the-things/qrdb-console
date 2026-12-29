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


// Unit tests for the table's row filter: which cells a filter lets through.
// Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { expect, test } from "@playwright/test";
import { dateFilterFromFields, rangeFilterFromFields } from "./filter-bounds.ts";
import type { FilterValue } from "./types.ts";
import { matchesFilter } from "./useDataTable.svelte.ts";

/** Whether the row filter keeps a row with this cell. */
function keeps(cell: unknown, value: FilterValue | undefined): boolean {
  if (value === undefined) throw new Error("the fields state no filter");
  return matchesFilter(cell, { columnId: "cell", value, operator: "between" });
}

test("a date filter with an open bound compares Date cells by the other bound", () => {
  const from2000 = dateFilterFromFields("2000-01-01T00:00", "");
  expect(keeps(new Date("2026-03-01T10:30"), from2000)).toBe(true);
  expect(keeps(new Date("1999-01-01T00:00"), from2000)).toBe(false);
  const until2000 = dateFilterFromFields("", "2000-01-01T00:00");
  expect(keeps(new Date("1955-06-01T00:00"), until2000)).toBe(true);
  expect(keeps(new Date("2001-01-01T00:00"), until2000)).toBe(false);
});

test("a date filter compares dates given as text and drops cells that are no date", () => {
  const from2000 = dateFilterFromFields("2000-01-01T00:00", "");
  expect(keeps("2026-03-01T10:30:00Z", from2000)).toBe(true);
  expect(keeps("1999-01-01T00:00:00Z", from2000)).toBe(false);
  expect(keeps(null, from2000)).toBe(false);
  expect(keeps("never", from2000)).toBe(false);
});

test("a number filter with an open bound compares by the other bound", () => {
  const atLeast5 = rangeFilterFromFields("5", "");
  expect(keeps(7, atLeast5)).toBe(true);
  expect(keeps("7", atLeast5)).toBe(true);
  expect(keeps(4, atLeast5)).toBe(false);
  expect(keeps("none", atLeast5)).toBe(false);
});
