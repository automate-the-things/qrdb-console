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

/** What a sheet says about a verification: of the checksum it shows, or of another one. */
export type ShownVerification =
  | { readonly of: "shown"; readonly result: VerifyResult }
  | { readonly of: "another"; readonly checksum: string };

/**
 * Whether the server checked another checksum than the one the sheet showed:
 * the backup was replaced under the same id. A failure can come before the
 * server knew a checksum; it then names none and counts for the shown one.
 */
export function checkedAnother(shownChecksum: string | undefined, result: VerifyResult): boolean {
  if (shownChecksum === undefined) return false;
  if (!result.valid && !result.expectedChecksum) return false;
  return result.expectedChecksum !== shownChecksum;
}

/**
 * What a sheet may say about a verification: only one asked for in the same
 * opening of the sheet, and as a result only for the checksum the server
 * checked.
 */
export function shownVerification(
  verification: Verification | null,
  opening: number,
  shown: BackupInfo | null,
): ShownVerification | null {
  if (verification === null || shown === null) return null;
  const { checksum, result } = verification;
  if (verification.opening !== opening || checksum === undefined) return null;
  const another = checkedAnother(checksum, result);
  if (shown.checksum === (another ? result.expectedChecksum : checksum)) return { of: "shown", result };
  return another && shown.checksum === checksum ? { of: "another", checksum: result.expectedChecksum ?? "" } : null;
}
