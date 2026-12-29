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

import { test, expect } from "@playwright/test";
import type { DatabaseInfo, Role } from "@qrdb/sdk";
import { databaseAccess } from "./databaseAccess.ts";

const DATABASES: DatabaseInfo[] = ["orders", "stock"].map((name) => ({
  name,
  backend: "pebble",
  status: "open",
}));

function role(name: string, ...permissions: string[]): Role {
  return {
    id: name,
    name,
    tenantId: "acme",
    permissions,
    system: false,
    createdAt: "",
    updatedAt: "",
  };
}

/** The names of the databases reached, or "unknown". */
function reached(...roles: Role[]): string[] | "unknown" {
  const access = databaseAccess(roles, DATABASES);
  return access.known ? access.databases.map((db) => db.name) : "unknown";
}

test.describe("databaseAccess", () => {
  test("no role, or roles without permissions, reach nothing", () => {
    expect(reached()).toEqual([]);
    expect(reached(role("empty"))).toEqual([]);
  });

  test("a wildcard reaches every database, whatever the other roles hold", () => {
    expect(reached(role("root", "*"))).toEqual(["orders", "stock"]);
    expect(reached(role("all", "database:*"))).toEqual(["orders", "stock"]);
    expect(reached(role("tenants", "tenants:list"), role("root", "*"))).toEqual([
      "orders",
      "stock",
    ]);
  });

  test("a role that names databases reaches those", () => {
    expect(reached(role("reader", "kv:read", "database:orders"))).toEqual(["orders"]);
    expect(reached(role("a", "database:stock"), role("b", "database:orders"))).toEqual([
      "orders",
      "stock",
    ]);
  });

  for (const permission of ["tenants:list", "kv:read", "admin:read", "databases:read"]) {
    test(`a role that grants only ${permission} leaves the access unknown`, () => {
      expect(reached(role("one", permission))).toBe("unknown");
    });
  }

  test("a role without a scope is not hidden by one that has it", () => {
    expect(reached(role("a", "database:orders"), role("b", "kv:read"))).toBe("unknown");
  });

  test("a scope that names no listed database leaves the access unknown", () => {
    expect(reached(role("a", "database:gone"))).toBe("unknown");
    expect(reached(role("a", "database:orders", "database:gone"))).toBe("unknown");
  });

  test("the reason names the role", () => {
    const access = databaseAccess([role("tenant-lister", "tenants:list")], DATABASES);
    expect(access).toEqual({
      known: false,
      reason: 'The permissions of the role "tenant-lister" do not say which databases they reach.',
    });
  });
});
