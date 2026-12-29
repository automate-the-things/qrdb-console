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

import type { BackupInfo, VerifyResult } from "@qrdb/sdk";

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

/** The answer to a verification, with what the user saw when they asked for it. */
export interface Verification {
  /** Which opening of the sheet asked. */
  readonly opening: number;
  /** Checksum of the backup the sheet showed, undefined when it showed none. */
  readonly checksum: string | undefined;
  readonly result: VerifyResult;
}

/**
 * The verification a sheet may show: only one asked for in the same opening of
 * the sheet and for the version of the backup it shows now.
 */
export function shownVerification(
  verification: Verification | null,
  opening: number,
  shown: BackupInfo | null,
): VerifyResult | null {
  if (verification === null || shown === null) return null;
  if (verification.opening !== opening || verification.checksum !== shown.checksum) return null;
  return verification.result;
}
