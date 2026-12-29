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

import type { SealMode, TenantBarrierInitRequest } from "@qrdb/sdk";
import { intOf, isIntAtLeast } from "../../../components/database/settings-validation.ts";
import { shellQuote } from "../../../lib/shell-quote.ts";

/** The sheet names Access > Tenants deep-links with `?sheet=`. */
export const CREATE_TENANT_SHEET = "create-tenant";

/** The per-tenant barrier sheets, each named `<kind>-<tenant id>`. */
export const BARRIER_SHEETS = ["barrier-init", "holders", "unseal", "enable-encryption"] as const;
export type BarrierSheet = (typeof BARRIER_SHEETS)[number];

/** The rule of the create form: a tenant ID is not blank and has no space around it. */
function isTenantId(id: string): boolean {
  return id !== "" && id === id.trim();
}

/**
 * Splits a `?sheet=` value into a barrier sheet and its tenant, or null when
 * it names no sheet or no valid tenant ID.
 */
export function parseBarrierSheet(sheet: string): { kind: BarrierSheet; tenantId: string } | null {
  for (const kind of BARRIER_SHEETS) {
    const prefix = `${kind}-`;
    if (!sheet.startsWith(prefix)) continue;
    const tenantId = sheet.slice(prefix.length);
    return isTenantId(tenantId) ? { kind, tenantId } : null;
  }
  return null;
}

/** The command a holder runs to submit a share of the tenant's barrier. */
export function quorumSubmitCommand(op: "seal" | "unseal" | "rekey", tenantId: string): string {
  return `qrdb tenant barrier-quorum submit --op ${op} --tenant-id ${shellQuote(tenantId)} --username <holder> --envelope <envelope-file> --key <key-file>`;
}

/** The command a holder runs to claim its share envelope. */
export function officerClaimCommand(tenantId: string): string {
  return `qrdb tenant barrier-officer claim --tenant-id ${shellQuote(tenantId)}`;
}

/** An init request with every value the command prints. */
export type BarrierInitForm = TenantBarrierInitRequest & { strategy: SealMode; threshold: number; shares: number };

/** The init command for a request; a passphrase is only ever a placeholder. */
export function barrierInitCommand(req: BarrierInitForm): string {
  const options: Partial<Record<SealMode, string>> = {
    passphrase: " --passphrase <passphrase>",
    shamir: ` --threshold ${shellQuote(req.threshold)} --shares ${shellQuote(req.shares)}`,
  };
  return `qrdb tenant barrier-init --id ${shellQuote(req.tenantId)} --strategy ${shellQuote(req.strategy)}${options[req.strategy] ?? ""} --cert-file <cert> --key-file <key>`;
}

/** The bounds the server's seal enforces: one share would be the key itself,
 * and a share's x-coordinate is a non-zero byte. */
export const SHAMIR_MIN_THRESHOLD = 2;
export const SHAMIR_MAX_SHARES = 255;

/** What is wrong with a typed Shamir M-of-N, or "" when the server can build it. */
export function shamirProblem(threshold: string | number, total: string | number): string {
  if (!isIntAtLeast(threshold, SHAMIR_MIN_THRESHOLD)) {
    return `The threshold must be a whole number of at least ${SHAMIR_MIN_THRESHOLD}.`;
  }
  if (!isIntAtLeast(total, intOf(threshold)) || intOf(total) > SHAMIR_MAX_SHARES) {
    return `Total shares must be a whole number from the threshold to ${SHAMIR_MAX_SHARES}.`;
  }
  return "";
}

/** What is wrong with the typed init form, or "" when it can be sent. */
export function barrierInitProblem(form: {
  strategy: SealMode;
  passphrase: string;
  confirm: string;
  threshold: string | number;
  shares: string | number;
}): string {
  if (form.strategy === "passphrase") {
    if (form.passphrase.length < 8) return "Passphrase must be at least 8 characters.";
    return form.passphrase === form.confirm ? "" : "Passphrases do not match.";
  }
  return form.strategy === "shamir" ? shamirProblem(form.threshold, form.shares) : "";
}

/** Triggers a browser download of a PEM certificate. Never a key. */
export function downloadPem(filename: string, pem: string): void {
  const blob = new Blob([pem], { type: "application/x-pem-file" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
