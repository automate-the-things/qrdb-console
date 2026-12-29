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

import type { BackupInfo } from "@qrdb/sdk";

/**
 * What a list refresh means for the open backup sheet: "same" leaves it alone;
 * "changed" reads the backup again; "replaced" (gone from the list, or listed
 * with another checksum) also drops what was verified, as it was verified for
 * bytes the server no longer names.
 */
export type RefreshEffect = "same" | "changed" | "replaced";

/** Compares the backup a sheet shows (null: none could be read) with its row in a refreshed list. */
export function refreshEffect(
  shown: BackupInfo | null,
  row: BackupInfo | undefined,
): RefreshEffect {
  if (row === undefined || row.checksum !== shown?.checksum) return "replaced";
  return row.status === shown.status && row.size === shown.size ? "same" : "changed";
}
