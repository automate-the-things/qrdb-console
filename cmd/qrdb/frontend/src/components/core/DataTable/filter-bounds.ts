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

// The conversion between the filter popup's fields and the range and date
// filters the table compares with. A filter is always a pair, so an open bound
// is the furthest value of its type; as a field, an open bound is empty.

/** A bound's field: text, or the number or null a bound number input gives. */
export type BoundField = string | number | null;

const EARLIEST_TIME = -8640000000000000;
const LATEST_TIME = 8640000000000000;

/** Whether the field states no bound. */
export function isOpenBound(field: BoundField): boolean {
  return field === null || field === "";
}

/** What a bound's number input holds, as an `<input type="number">` reports it. */
export interface BoundInput {
  readonly value: string;
  readonly validity: { readonly badInput: boolean };
}

/**
 * The bound a number input states after an edit. The browser reports an
 * unfinished number, such as a lone minus sign, as bad input with an empty
 * value: it states no new bound, so the last one stays. Only a field that is
 * really empty opens the bound.
 */
export function boundFromInput(input: BoundInput, last: BoundField): BoundField {
  if (input.validity.badInput || !Number.isFinite(Number(input.value))) return last;
  return input.value;
}

/** The range filter the fields state, or undefined when both bounds are open. */
export function rangeFilterFromFields(
  min: BoundField,
  max: BoundField,
): [number, number] | undefined {
  if (isOpenBound(min) && isOpenBound(max)) {
    return undefined;
  }
  return [
    isOpenBound(min) ? -Infinity : Number(min),
    isOpenBound(max) ? Infinity : Number(max),
  ];
}

/** The [min, max] fields that state a range filter. */
export function fieldsFromRangeFilter(range: readonly [number, number]): [string, string] {
  const [min, max] = range;
  return [min === -Infinity ? "" : String(min), max === Infinity ? "" : String(max)];
}

/** The date filter the fields state, or undefined when both bounds are open. */
export function dateFilterFromFields(from: string, to: string): [Date, Date] | undefined {
  if (isOpenBound(from) && isOpenBound(to)) {
    return undefined;
  }
  return [
    new Date(isOpenBound(from) ? EARLIEST_TIME : from),
    new Date(isOpenBound(to) ? LATEST_TIME : to),
  ];
}

/** The [from, to] fields that state a date filter. */
export function fieldsFromDateFilter(range: readonly [Date, Date]): [string, string] {
  const [from, to] = range;
  return [
    from.getTime() === EARLIEST_TIME ? "" : localDateTimeField(from),
    to.getTime() === LATEST_TIME ? "" : localDateTimeField(to),
  ];
}

/** A date as a datetime-local input states it: local time, to the minute. */
function localDateTimeField(date: Date): string {
  const pad = (part: number, width = 2): string => String(part).padStart(width, "0");
  const day = `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
