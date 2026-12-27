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

// The vector page's shared pieces: the sheet names, the enum labels and the
// parsers its forms use.

import type { Client, VectorData } from "@qrdb/sdk";

export type VectorClient = NonNullable<Client["vector"]>;

/** ?sheet= names. A vector sheet is vec-v-<namespace>/<id>. */
export const CREATE_NS_SHEET = "vec-ns-create";
export const UPSERT_SHEET = "vec-upsert";
export const BATCH_SHEET = "vec-batch";
export const VECTOR_SHEET = "vec-v-";

export function vectorSheet(namespace: string, id: string): string {
  return `${VECTOR_SHEET}${namespace}/${id}`;
}

/** The namespace and id a vector sheet names, or null. Namespaces hold no "/". */
export function parseVectorSheet(sheet: string): { namespace: string; id: string } | null {
  if (!sheet.startsWith(VECTOR_SHEET)) return null;
  const rest = sheet.slice(VECTOR_SHEET.length);
  const at = rest.indexOf("/");
  if (at <= 0 || at === rest.length - 1) return null;
  return { namespace: rest.slice(0, at), id: rest.slice(at + 1) };
}

/** The SDK maps the wire's metric and index names to enum numbers. */
export const METRIC_LABELS: Record<number, string> = { 0: "Cosine", 1: "Euclidean", 2: "Dot product" };
export const INDEX_LABELS: Record<number, string> = { 0: "HNSW", 1: "Flat", 2: "IVF" };

export const METRIC_OPTIONS = [
  { value: "0", label: "Cosine" },
  { value: "1", label: "Euclidean" },
  { value: "2", label: "Dot product" },
];

export function enumLabel(value: unknown, labels: Record<number, string>): string {
  if (typeof value === "number") return labels[value] ?? String(value);
  if (typeof value === "string" && value !== "") return value;
  return "unknown";
}

export interface NamespaceInfoView {
  dimension: number;
  distanceMetric: string;
  indexType: string;
  vectorCount: number;
}

/** A namespace info response in either field spelling. */
export function namespaceInfoView(raw: unknown): NamespaceInfoView {
  const n = (raw ?? {}) as Record<string, unknown>;
  return {
    dimension: (n.dimension as number) ?? (n.dimensions as number) ?? 0,
    distanceMetric: enumLabel(n.distanceMetric ?? n.distance_metric, METRIC_LABELS),
    indexType: enumLabel(n.indexType ?? n.index_type, INDEX_LABELS),
    vectorCount: (n.vectorCount as number) ?? (n.vector_count as number) ?? 0,
  };
}

export interface IndexStatsView {
  /** Null when the answer carries no count. */
  totalVectors: number | null;
  dimensions: number;
  indexType: string;
  /** Null when the answer carries none: only the REST API sends it. */
  distanceMetric: string | null;
}

/** An index stats response in either field spelling. */
export function indexStatsView(raw: unknown): IndexStatsView {
  const s = (raw ?? {}) as Record<string, unknown>;
  const metric = s.distanceMetric ?? s.distance_metric ?? null;
  return {
    totalVectors: (s.vectorCount as number) ?? (s.vector_count as number) ?? null,
    dimensions: (s.dimensions as number) ?? (s.dimension as number) ?? 0,
    indexType: enumLabel(s.indexType ?? s.index_type, INDEX_LABELS),
    distanceMetric: metric === null ? null : enumLabel(metric, METRIC_LABELS),
  };
}

export function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Comma-separated numbers, strictly: the error names the first entry that
 * is not a finite number, or else the first empty one. `incomplete` marks
 * the empty entry, which "0.1," has while the next number is being typed.
 * Empty input is no vector and no error.
 */
export function parseVectorStrict(raw: string): { value: number[] | null; error: string; incomplete: boolean } {
  const parts = raw.split(",").map((v) => v.trim());
  if (parts.every((p) => p === "")) return { value: null, error: "", incomplete: false };
  const invalid = parts.find((p) => p !== "" && !Number.isFinite(Number(p)));
  if (invalid !== undefined) return { value: null, error: `Invalid number: ${invalid}`, incomplete: false };
  const empty = parts.indexOf("");
  if (empty >= 0) return { value: null, error: `Vector entry ${empty + 1} is empty.`, incomplete: true };
  return { value: parts.map(Number), error: "", incomplete: false };
}

/** A JSON object, or an error message naming what. Empty input is an error. */
export function parseJsonObject(raw: string, what: string): Record<string, unknown> | string {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  return `${what} must be a JSON object.`;
}

/**
 * The list route sends uint64 ids as JSON numbers, which JavaScript has
 * already rounded past 2^53 (9007199254740993 arrives as
 * 9007199254740992). Such an id may name a different vector, so it never
 * reaches getVector or updateMetadata. Returns the id as shown, or null
 * when it is exact.
 */
export function unsafeNumericId(id: unknown): string | null {
  if (typeof id === "number") {
    return Number.isSafeInteger(id) || !Number.isInteger(id) ? null : String(id);
  }
  if (typeof id === "string" && /^\d+$/.test(id) && BigInt(id) > BigInt(Number.MAX_SAFE_INTEGER)) {
    return id;
  }
  return null;
}

/**
 * Why a typed vector ID cannot be sent, or null when it can. The server's
 * IDs are uint64 above 0. The transports send an all-digit ID as a JSON
 * number, which Number() rounds onto a different ID past 2^53 - 1. The
 * message starts with "id", for the caller to say whose.
 */
export function vectorIdError(id: string): string | null {
  if (!/^[1-9]\d*$/.test(id)) {
    return `id "${id}" must be a whole number from 1 to ${Number.MAX_SAFE_INTEGER}.`;
  }
  if (BigInt(id) > BigInt(Number.MAX_SAFE_INTEGER)) {
    return `id ${id} exceeds the largest exact numeric id (${Number.MAX_SAFE_INTEGER}).`;
  }
  return null;
}

/** A batch of {id, vector, metadata?} objects, or the first problem found. */
export function parseBatchVectors(raw: string): VectorData[] | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return "Batch must be a JSON array of {id, vector, metadata?} objects.";
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return "Batch must be a non-empty JSON array of {id, vector, metadata?} objects.";
  }
  const out: VectorData[] = [];
  for (const [i, item] of parsed.entries()) {
    const o = item as Record<string, unknown> | null;
    const vec = o?.vector;
    if (
      o === null ||
      typeof o !== "object" ||
      typeof o.id !== "string" ||
      o.id === "" ||
      !Array.isArray(vec) ||
      vec.length === 0 ||
      !vec.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      return `Batch item ${i + 1} needs a string id and a vector of finite numbers.`;
    }
    const idError = vectorIdError(o.id);
    if (idError !== null) return `Batch item ${i + 1} ${idError}`;
    const md = o.metadata;
    if (md !== undefined && (typeof md !== "object" || md === null || Array.isArray(md))) {
      return `Batch item ${i + 1} metadata must be a JSON object.`;
    }
    out.push({
      id: o.id,
      vector: vec as number[],
      ...(md !== undefined ? { metadata: md as Record<string, unknown> } : {}),
      version: 0,
      createdAt: 0,
      updatedAt: 0,
    });
  }
  return out;
}

/** A search or list row: id, score and metadata as the table shows them. */
export interface ResultRow {
  index: number;
  id: string;
  score: number;
  metadata: string;
}

export function resultRows(results: readonly unknown[]): ResultRow[] {
  return results.map((result, i) => {
    const r = result as Record<string, unknown>;
    return {
      index: i + 1,
      id: String(r.id ?? ""),
      score: (r.score as number) ?? (r.distance as number) ?? 0,
      metadata: JSON.stringify(r.metadata ?? {}),
    };
  });
}
