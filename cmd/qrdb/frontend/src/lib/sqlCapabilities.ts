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

/**
 * What the server's build says about SQL. The default server image is built
 * without SQL, MySQL and PostgreSQL, and accepts a protocol setting it cannot
 * serve.
 */

import type { CapabilitiesResponse, Client } from "@qrdb/sdk";

export type SqlProtocol = "mysql" | "postgresql";

/** The SQL flags of a capabilities answer; undefined when not reported. */
export interface SqlCapabilities {
  readonly sql: boolean | undefined;
  readonly mysql: boolean | undefined;
  readonly postgresql: boolean | undefined;
}

/** No answer yet, or none to be had: restricts nothing. */
export const SQL_UNREPORTED: SqlCapabilities = { sql: undefined, mysql: undefined, postgresql: undefined };

/** Reads the SQL flags, which the server sends and the SDK type does not declare. */
export function sqlCapabilities(caps: CapabilitiesResponse): SqlCapabilities {
  const fields = caps as unknown as Record<string, unknown>;
  const flag = (name: string): boolean | undefined => {
    const value = fields[name];
    return typeof value === "boolean" ? value : undefined;
  };
  return { sql: flag("sql"), mysql: flag("mysql"), postgresql: flag("postgresql") };
}

/** Asks the server for its SQL flags; a refused call reports none. */
export async function fetchSqlCapabilities(client: Client): Promise<SqlCapabilities> {
  try {
    return sqlCapabilities(await client.admin.capabilities());
  } catch {
    return SQL_UNREPORTED;
  }
}

/** Why the server cannot serve the protocol, or "" unless it reports so. */
export function protocolAbsence(caps: SqlCapabilities, protocol: SqlProtocol): string {
  if (caps[protocol] !== false) return "";
  return `This server was built without ${protocol === "mysql" ? "MySQL" : "PostgreSQL"} support.`;
}
