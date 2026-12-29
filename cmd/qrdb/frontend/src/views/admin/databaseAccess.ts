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

import type { DatabaseInfo, Role } from "@qrdb/sdk";

/** The databases a set of roles reaches, or why that cannot be told. */
export type DatabaseAccess =
  | { readonly known: true; readonly databases: readonly DatabaseInfo[] }
  | { readonly known: false; readonly reason: string };

/** The permission scope entry that names a database: `database:<name>`. */
const SCOPE_PREFIX = "database:";

/**
 * Reads the databases that roles reach from their stored permissions. The
 * server has no answer to ask for: its authorization decision is about a
 * resource and an action, never about a database. So only three things count
 * as known: a role without permissions reaches nothing, `*` and `database:*`
 * reach every database, and a role that names listed databases reaches those.
 * Any other permission set leaves the whole answer unknown.
 */
export function databaseAccess(
  roles: readonly Role[],
  databases: readonly DatabaseInfo[],
): DatabaseAccess {
  if (roles.some((r) => r.permissions.some((p) => p === "*" || p === `${SCOPE_PREFIX}*`))) {
    return { known: true, databases };
  }
  const listed = new Set(databases.map((db) => db.name));
  const reached = new Set<string>();
  for (const role of roles) {
    if (role.permissions.length === 0) continue;
    const scope = role.permissions
      .filter((p) => p.startsWith(SCOPE_PREFIX))
      .map((p) => p.slice(SCOPE_PREFIX.length));
    if (scope.length === 0 || !scope.every((name) => listed.has(name))) {
      return {
        known: false,
        reason: `The permissions of the role "${role.name}" do not say which databases they reach.`,
      };
    }
    for (const name of scope) reached.add(name);
  }
  return { known: true, databases: databases.filter((db) => reached.has(db.name)) };
}
