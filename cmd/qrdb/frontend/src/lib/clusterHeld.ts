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

import { TransportError } from "@qrdb/sdk";

/**
 * Whether a seal status call was refused with 503 SEALED: the node barrier
 * is unsealed, but a cluster seal holds the node (or it cannot confirm the
 * seal records), so it answers no status question and admits only the
 * authenticated cluster unseal.
 *
 * The SDK reduces the server's {"error":"barrier sealed","code":"SEALED"}
 * body to its error text, so the refusal reads "...: barrier sealed".
 */
export function isClusterHeldError(err: unknown): boolean {
  return (
    err instanceof TransportError &&
    err.statusCode === 503 &&
    (err.message.endsWith(": barrier sealed") || err.message.includes('"code":"SEALED"'))
  );
}
