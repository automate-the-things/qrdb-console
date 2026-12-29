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

/** The columns of the volume pool list and the text of its byte counts. */

import type { Client } from "@qrdb/sdk";
import type { Column } from "../../components/core/DataTable/types.ts";
import { escapeHtml } from "../../lib/html.ts";

/** The SDK's package index does not re-export the volume pool types. */
export type VolumePool = Awaited<ReturnType<Client["volumePools"]["list"]>>["pools"][number];

const UNITS = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"] as const;

/**
 * Formats a byte count in binary units. Anything but a finite number that is
 * not negative has no size to show and gives a dash.
 */
export function formatBytes(n: unknown): string {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return "—";
  let v = n;
  let i = 0;
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : v.toFixed(1)} ${UNITS[i]}`;
}

/** Formats a pool's capacity; zero means derived. */
export function formatCapacity(n: unknown): string {
  return n === 0 ? "derived" : formatBytes(n);
}

export const volumePoolColumns: Column<VolumePool>[] = [
  { id: "name", header: "Name", accessor: "name", sortable: true, filterable: true, filterType: "text" },
  { id: "provider", header: "Provider", accessor: "provider", sortable: true },
  { id: "capacity", header: "Capacity", accessor: (row: VolumePool) => row.capacityBytes,
    render: (_value: unknown, row: VolumePool) => escapeHtml(formatCapacity(row.capacityBytes)), sortable: true },
  { id: "reserved", header: "Reserved", accessor: (row: VolumePool) => row.reservedBytes,
    render: (_value: unknown, row: VolumePool) => escapeHtml(formatBytes(row.reservedBytes)), sortable: true },
  { id: "used", header: "Used", accessor: (row: VolumePool) => row.usedBytes,
    render: (_value: unknown, row: VolumePool) => escapeHtml(formatBytes(row.usedBytes)), sortable: true },
  { id: "tenants", header: "Tenants", accessor: (row: VolumePool) => String(row.tenantCount), sortable: true, align: "center" },
  { id: "overcommit", header: "Overcommit", accessor: (row: VolumePool) => `${row.overcommit}x`, sortable: true, align: "center" },
  {
    id: "nodes",
    header: "Nodes (ready/total)",
    accessor: (row: VolumePool) => {
      const n = row.nodes;
      return `${n.ready}/${n.ready + n.locked + n.unavailable + n.unmapped}`;
    },
    align: "center",
  },
];
