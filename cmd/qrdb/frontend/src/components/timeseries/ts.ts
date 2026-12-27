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

// Shared helpers of the time series page and its sections.

import type { Client, TSDataPoint, TSTag } from "@qrdb/sdk";
import type { Option } from "../ui/index.ts";

export type TimeSeriesClient = NonNullable<Client["timeSeries"]>;

/** The write sheet. */
export const WRITE_SHEET = "ts-write";
/** The selected metric: ?sheet=ts-metric-<metric>. */
export const METRIC_SHEET = "ts-metric-";
/** A data point: ?sheet=ts-point-<metric>/<timestamp ns>. */
export const POINT_SHEET = "ts-point-";

export interface TimeSeriesRow {
  metric: string;
  timestampNs: number;
  value: number;
  tags: readonly TSTag[];
}

/** AggFunc names, indexed by their numeric value (SDK AggFunc 0..8). */
export const AGG_FUNC_NAMES = ["None", "Avg", "Sum", "Min", "Max", "Count", "Percentile", "First", "Last"] as const;

// The AggFunc values every transport accepts: the REST handler's aggFuncMap
// (pkg/api/rest/handlers_timeseries.go) knows avg, sum, min, max, count and
// percentile only, so the menus offer those (First and Last would be a 400).
const SUPPORTED_AGG_FUNCS: readonly number[] = [1, 2, 3, 4, 5, 6];

/** The aggregate section always needs a function. */
export const AGG_OPTIONS: readonly Option[] = SUPPORTED_AGG_FUNCS.map((fn) => ({
  value: String(fn),
  label: AGG_FUNC_NAMES[fn] ?? String(fn),
}));

/** Rich query and retention may also run without one (0, "None"). */
export const OPTIONAL_AGG_OPTIONS: readonly Option[] = [{ value: "0", label: "None" }, ...AGG_OPTIONS];

export function aggName(fn: number): string {
  return AGG_FUNC_NAMES[fn] ?? String(fn);
}

export function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString();
}

export function formatTags(tags: readonly TSTag[] | undefined): string {
  if (!tags || tags.length === 0) return "";
  return tags.map((t) => `${t.key}=${t.value}`).join(", ");
}

export function toDateTimeLocal(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromDateTimeLocal(s: string): number {
  return new Date(s).getTime();
}

/**
 * Parses "k=v,k=v" tag pairs, or returns an error naming the first pair
 * without "=" or without a key, or the first repeated key: the wire carries
 * tags as an object, which would keep only one of its values. Empty pairs
 * ("k=v,") are ignored. Like the other parsers' errors it starts in lower
 * case, for a "Line N: " prefix.
 */
export function parseTags(raw: string): TSTag[] | string {
  const tags: TSTag[] = [];
  for (const pair of raw.split(",")) {
    if (pair.trim() === "") continue;
    const idx = pair.indexOf("=");
    const key = pair.substring(0, idx).trim();
    if (idx < 0 || key === "") return `tag "${pair.trim()}" must be key=value.`;
    if (tags.some((tag) => tag.key === key)) return `tag key "${key}" is repeated.`;
    tags.push({ key, value: pair.substring(idx + 1).trim() });
  }
  return tags;
}

const DURATION_UNITS: { suffix: string; label: string; ns: number }[] = [
  { suffix: "d", label: "days", ns: 86_400_000_000_000 },
  { suffix: "h", label: "hours", ns: 3_600_000_000_000 },
  { suffix: "m", label: "minutes", ns: 60_000_000_000 },
  { suffix: "s", label: "seconds", ns: 1_000_000_000 },
  { suffix: "ms", label: "milliseconds", ns: 1_000_000 },
];

/**
 * Parses a duration such as "90s", "5m", "2h", "7d", "250ms" or a bare
 * number of nanoseconds. Returns null when empty or invalid.
 */
export function parseDurationNs(raw: string): number | null {
  const s = raw.trim();
  if (s === "") return null;
  const m = /^(\d+(?:\.\d+)?)\s*(ns|ms|s|m|h|d)?$/.exec(s);
  if (m === null) return null;
  const n = parseFloat(m[1] ?? "");
  const unit = m[2] ?? "ns";
  if (unit === "ns") return Math.round(n);
  const u = DURATION_UNITS.find((d) => d.suffix === unit);
  return u ? Math.round(n * u.ns) : null;
}

/** Renders nanoseconds in the largest whole human unit ("2 hours"). */
export function formatDurationNs(ns: number): string {
  if (ns <= 0) return "0";
  for (const u of DURATION_UNITS) {
    if (ns >= u.ns) {
      const v = ns / u.ns;
      const shown = Number.isInteger(v) ? String(v) : v.toFixed(2);
      return `${shown} ${v === 1 ? u.label.slice(0, -1) : u.label}`;
    }
  }
  return `${ns} ns`;
}

/** The hint under a duration field: "2 hours (7200000000000 ns)". */
export function durationHint(raw: string): string {
  const ns = parseDurationNs(raw);
  return ns === null ? "" : `${formatDurationNs(ns)} (${ns} ns)`;
}

export function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const INT64_MAX = BigInt("9223372036854775807");

/** An exact Unix nanosecond timestamp, or an error message. */
export function parseTimestampNs(raw: string): number | string {
  const tsRaw = raw.trim();
  if (!/^\d+$/.test(tsRaw)) return "timestamp must be Unix nanoseconds.";
  // The binding sends a JavaScript number as JSON, exact only to 2^53:
  // adjacent nanoseconds can round to one value and overwrite each other
  // in storage, and a value exact in binary (1700000000000000256) can
  // still serialize to another decimal (1700000000000000300). Compare
  // the decimal the wire carries with the input and reject any change.
  const exactNs = BigInt(tsRaw);
  if (exactNs > INT64_MAX) return "timestamp is out of range.";
  const timestampNs = Number(tsRaw);
  const wireNs = JSON.stringify(timestampNs);
  if (wireNs !== exactNs.toString()) {
    return `timestamp ${exactNs} cannot be represented exactly (nearest is ${wireNs}).`;
  }
  return timestampNs;
}

/** A finite series value, or an error message. */
export function parseValue(raw: string): number | string {
  // The whole field must be a finite number: parseFloat would take the
  // prefix of "12oops", and "1e309" overflows to Infinity, which JSON
  // sends as null (stored as 0).
  const value = raw.trim() === "" ? NaN : Number(raw);
  return Number.isFinite(value) ? value : "value must be a valid number.";
}

/** A parser's message as a sentence of its own. */
export function sentence(message: string): string {
  return message.charAt(0).toUpperCase() + message.slice(1);
}

/**
 * Parses batch lines of the form `timestamp,value[,k=v;k=v]`. Returns the
 * points or an error message naming the first bad line.
 */
export function parseBatch(metric: string, raw: string): TSDataPoint[] | string {
  const points: TSDataPoint[] = [];
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    if (line === "") continue;
    const parts = line.split(",");
    if (parts.length < 2 || parts.length > 3) {
      return `Line ${i + 1}: expected timestamp,value[,k=v;k=v].`;
    }
    const timestampNs = parseTimestampNs(parts[0] ?? "");
    if (typeof timestampNs === "string") return `Line ${i + 1}: ${timestampNs}`;
    const value = parseValue(parts[1] ?? "");
    if (typeof value === "string") return `Line ${i + 1}: ${value}`;
    const tags = parseTags((parts[2] ?? "").replaceAll(";", ","));
    if (typeof tags === "string") return `Line ${i + 1}: ${tags}`;
    points.push({ metric, value, timestampNs, ...(tags.length > 0 ? { tags } : {}) });
  }
  if (points.length === 0) return "Enter at least one line.";
  return points;
}
