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

import type { Client } from "@qrdb/sdk";

/** Whether a tenant page is proven to be the caller's own tenant. */
export type OwnTenantProof = { proven: true } | { proven: false; reason: string };

/**
 * Proves that tenantId is the caller's own tenant, from the server's own
 * answer. No shipped call returns the caller's tenant, so the proof is the
 * trust-anchor list: the server answers it only for the caller's own tenant
 * (tenant.Confine, no system-tenant lift). A success proves ownership; any
 * failure (cross-tenant refusal, missing permission, not configured,
 * network) is "not proven". An empty tenantId is never proven and makes no
 * call, because the server reads an empty tenant as the caller's own.
 */
export async function proveOwnTenant(client: Client, tenantId: string): Promise<OwnTenantProof> {
  if (tenantId.trim() === "") {
    return { proven: false, reason: "no tenant is named on this page" };
  }
  try {
    await client.tenants.listTrustAnchors(tenantId);
    return { proven: true };
  } catch (err: unknown) {
    const reason = err instanceof Error && err.message !== "" ? err.message : "the ownership check failed";
    return { proven: false, reason };
  }
}
