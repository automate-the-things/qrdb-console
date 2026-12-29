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

// The user, role and group forms against a server that, like the real one,
// serves the caller's own tenant only and refuses to re-permission a
// built-in role. The shared mock accepts both, so this spec wraps it.

import { test, expect, secondLaunchEmbeddedState, injectError } from "./fixtures/wails-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;

/** The tenant the signed-in administrator belongs to. */
const OWN = "system";

interface RecordedCall {
  method: string;
  req: Record<string, unknown>;
}

/**
 * Wraps the user, role and group bindings with the server's tenant rules and
 * records every request. The unwrapped functions stay reachable for seeding.
 * The shared mock sets window.go from a script of its own, and Playwright does
 * not promise which of two init scripts runs first. So this one wraps the
 * bindings when they are set, or at once when they already are.
 */
async function injectOwnTenantServer(page: Page, caller = OWN): Promise<void> {
  await page.addInitScript((own: string) => {
    type Req = Record<string, unknown>;
    type Fn = (...args: unknown[]) => Promise<unknown>;
    interface RoleRow {
      id: string;
      tenant?: string;
      system?: boolean;
    }
    interface Go {
      main: Record<string, Record<string, Fn>>;
    }
    const w = window as unknown as Record<string, unknown>;

    const wrap = ({ main }: Go): void => {
      const raw = {
        user: { ...main.UserBinding },
        role: { ...main.RoleBinding },
        group: { ...main.GroupBinding },
      };
      const calls: { method: string; req: Req }[] = [];
      const builtIn = new Set<string>();
      // rolePageSize pages the role list; failRolePage refuses that page.
      const paging: { rolePageSize?: number; failRolePage?: number } = {};
      w.__OWN_TENANT__ = Object.assign(paging, { raw, calls, builtIn });

      const record = (method: string, req: unknown): Req => {
        const copy = JSON.parse(JSON.stringify(req ?? {})) as Req;
        calls.push({ method, req: copy });
        return copy;
      };
      // pkg/tenant: an absent tenant is the caller's, any other is refused.
      const confine = (req: Req, key: string, action: string): Req => {
        const asked = (req[key] as string | undefined) || own;
        if (asked !== own) {
          throw new Error(
            `tenant: caller in tenant ${own} is not permitted to ${action} in tenant ${asked}`,
          );
        }
        return { ...req, [key]: own };
      };
      const withSystem = (role: RoleRow): RoleRow =>
        builtIn.has(role.id) ? { ...role, system: true } : role;

      main.UserBinding.Create = async (req) =>
        raw.user.Create(confine(record("UserBinding.Create", req), "tenant_id", "create user"));
      main.UserBinding.Update = async (req) => raw.user.Update(record("UserBinding.Update", req));

      main.RoleBinding.Create = async (req) =>
        raw.role.Create(confine(record("RoleBinding.Create", req), "tenant_id", "create role"));
      main.RoleBinding.Update = async (req) => {
        const r = record("RoleBinding.Update", req);
        if (builtIn.has(r.id as string) && r.permissions !== undefined) {
          throw new Error(`role: system role cannot be re-permissioned: ${String(r.id)}`);
        }
        return raw.role.Update(r);
      };
      main.RoleBinding.Get = async (id) => withSystem((await raw.role.Get(id)) as RoleRow);
      main.RoleBinding.List = async (req) => {
        const r = record("RoleBinding.List", req);
        const page = (await raw.role.List({ ...r, tenant_id: r.tenant_id || own })) as {
          roles: RoleRow[];
          total: number;
        };
        const all = page.roles.map(withSystem);
        const size = paging.rolePageSize ?? all.length;
        const n = (r.page as number | undefined) ?? 1;
        if (n === paging.failRolePage) throw new Error(`role: page ${n} refused`);
        return { roles: all.slice((n - 1) * size, n * size), total: all.length, hasMore: n * size < all.length };
      };

      // The mock knows no permission; two are enough to have rows to pick.
      main.RoleBinding.ListPermissions = async () => ({
        categories: [
          { name: "Read keys", group: "KV", permissions: ["kv:read"] },
          { name: "Write keys", group: "KV", permissions: ["kv:write"] },
        ],
      });

      main.GroupBinding.Create = async (req) =>
        raw.group.Create(confine(record("GroupBinding.Create", req), "tenantID", "create group"));
      main.GroupBinding.List = async (req) =>
        raw.group.List(confine(record("GroupBinding.List", req), "tenantID", "list groups"));
    };

    let go = w.go as Go | undefined;
    if (go !== undefined) wrap(go);
    Object.defineProperty(w, "go", {
      configurable: true,
      enumerable: true,
      get: () => go,
      set: (bindings: Go) => {
        wrap(bindings);
        go = bindings;
      },
    });
  }, caller);
}

/** Loads the app and waits for the shell. */
async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
}

/** Opens one admin page from the sidebar. */
async function openPage(page: Page, name: "Users" | "Roles" | "Groups"): Promise<void> {
  await page.locator("aside").getByText(name, { exact: true }).click();
  await expect(page.locator(".breadcrumbs").getByText(name, { exact: true })).toBeVisible();
}

/** Creates a record through the unwrapped binding, in any tenant. */
async function seed(
  page: Page,
  kind: "user" | "role" | "group",
  req: Record<string, unknown>,
): Promise<string> {
  return page.evaluate(
    async ({ kind, req }) => {
      const own = (window as unknown as Record<string, unknown>).__OWN_TENANT__ as {
        raw: Record<string, { Create: (r: unknown) => Promise<{ id: string }> }>;
        builtIn: Set<string>;
      };
      const { id } = await own.raw[kind].Create(req);
      if (req.system === true) own.builtIn.add(id);
      return id;
    },
    { kind, req },
  );
}

/** Assigns a role to a user, as an earlier session would have. */
async function assignRole(page: Page, userId: string, roleId: string): Promise<void> {
  await page.evaluate(
    ([u, r]) =>
      (
        window as unknown as {
          go: { main: { RoleBinding: { Assign: (u: string, r: string) => Promise<void> } } };
        }
      ).go.main.RoleBinding.Assign(u, r),
    [userId, roleId] as const,
  );
}

/** Serves the role list in pages of one role; failPage is refused. */
async function pageRolesByOne(page: Page, failPage?: number): Promise<void> {
  await page.evaluate((fail) => {
    Object.assign((window as unknown as Record<string, object>).__OWN_TENANT__, {
      rolePageSize: 1,
      failRolePage: fail,
    });
  }, failPage);
}

/** Opens the edit form of the user or role named in the open list. */
async function openRecord(page: Page, name: string): Promise<void> {
  await page.getByRole("cell", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name: /^Edit (User|Role)$/ })).toBeVisible();
}

/** The recorded requests of one binding method. */
async function calls(page: Page, method: string): Promise<Record<string, unknown>[]> {
  const all = await page.evaluate(
    () =>
      (
        (window as unknown as Record<string, unknown>).__OWN_TENANT__ as {
          calls: RecordedCall[];
        }
      ).calls,
  );
  return all.filter((c) => c.method === method).map((c) => c.req);
}

/** Asserts that no recorded request named a tenant other than the caller's. */
async function expectOwnTenantOnly(page: Page, caller = OWN): Promise<void> {
  const named = await page.evaluate(() =>
    (
      (window as unknown as Record<string, unknown>).__OWN_TENANT__ as { calls: RecordedCall[] }
    ).calls
      .map((c) => c.req.tenant_id || c.req.tenantID || c.req.tenantId)
      .filter((t) => t !== undefined && t !== ""),
  );
  expect(named.filter((t) => t !== caller)).toEqual([]);
}

/** Asserts that one create was sent and that it names no tenant, not even the caller's. */
async function expectCreateWithoutTenant(page: Page, method: string): Promise<void> {
  const sent = await calls(page, method);
  expect(sent).toHaveLength(1);
  expect(Object.keys(sent[0]).filter((key) => /tenant/i.test(key))).toEqual([]);
}

// The caller of another tenant shows that no form assumes the system tenant.
for (const caller of [OWN, "acme"]) {
  test.describe(`Create forms for a caller in tenant ${caller}`, () => {
    test.use({
      mockState: {
        ...secondLaunchEmbeddedState,
        tenants: ["default", OWN, "acme"].map((id) => ({ id, name: id })),
        callerTenant: caller,
      },
    });

    test.beforeEach(async ({ page }) => {
      await injectOwnTenantServer(page, caller);
      await openApp(page);
    });

    test("a user is created in the caller's tenant, with no tenant picker", async ({ page }) => {
      await seed(page, "role", { name: "own-role", tenantId: caller });
      await seed(page, "role", { name: "other-role", tenantId: "default" });
      await openPage(page, "Users");
      await page.getByRole("button", { name: "Create User" }).click();

      await expect(page.getByTestId("user-tenant")).toContainText("Your tenant");
      await expect(page.locator("#user-detail-tenant")).toHaveCount(0);
      await expect(page.getByTestId("user-role-own-role")).toBeVisible();
      await expect(page.getByTestId("user-role-other-role")).toHaveCount(0);
      await page.getByPlaceholder("Enter username").fill("dana");
      await page.getByRole("button", { name: "Create", exact: true }).click();
      await expect(page.getByText('User "dana" created')).toBeVisible();
      await expectCreateWithoutTenant(page, "UserBinding.Create");
      await expectOwnTenantOnly(page, caller);

      await openRecord(page, "dana");
      await expect(page.getByTestId("user-tenant").locator("p")).toHaveText(caller);
    });

    test("a role is created in the caller's tenant, with no tenant picker", async ({ page }) => {
      await openPage(page, "Roles");
      await page.getByRole("button", { name: "Create Role" }).click();
      await expect(page.getByTestId("role-tenant")).toContainText("Your tenant");
      await expect(page.locator("#role-detail-tenant")).toHaveCount(0);
      await page.getByPlaceholder("Enter role name").fill("auditor");
      await page.getByRole("button", { name: "Create", exact: true }).click();
      await expect(page.getByText('Role "auditor" created')).toBeVisible();
      await expectCreateWithoutTenant(page, "RoleBinding.Create");
      await expectOwnTenantOnly(page, caller);

      await openRecord(page, "auditor");
      await expect(page.getByTestId("role-tenant").locator("p")).toHaveText(caller);
    });

    test("a group is created in the caller's tenant, with no tenant picker", async ({ page }) => {
      await seed(page, "role", { name: "own-role", tenantId: caller });
      await seed(page, "role", { name: "other-role", tenantId: "default" });
      await openPage(page, "Groups");
      await page.getByTestId("groups-create").click();

      const sheet = page.getByTestId("group-create-sheet");
      await expect(sheet.getByTestId("group-roles")).toContainText("own-role");
      await expect(sheet.getByTestId("group-roles")).not.toContainText("other-role");
      await expect(sheet.getByTestId("group-tenant")).toContainText("Your tenant");
      await expect(sheet.getByRole("combobox")).toHaveCount(0);
      await page.getByTestId("group-name").fill("operators");
      await page.getByTestId("group-save").click();
      await expect(page.getByText('Group "operators" created')).toBeVisible();
      await expectCreateWithoutTenant(page, "GroupBinding.Create");
      await expectOwnTenantOnly(page, caller);

      await page.getByRole("cell", { name: "operators", exact: true }).click();
      await expect(
        page.getByTestId("group-detail-sheet").getByTestId("group-tenant"),
      ).toContainText(caller);
    });
  });
}

test.describe("Access forms in the caller's own tenant", () => {
  test.use({
    mockState: {
      ...secondLaunchEmbeddedState,
      tenants: [
        { id: "default", name: "Default" },
        { id: OWN, name: "System" },
      ],
      callerTenant: OWN,
    },
  });

  test.beforeEach(async ({ page }) => {
    await injectOwnTenantServer(page);
    await openApp(page);
  });

  test.describe("groups list", () => {
    test("lists the caller's groups, with no tenant filter", async ({ page }) => {
      await seed(page, "group", { name: "own-group", tenantID: OWN });
      await seed(page, "group", { name: "other-group", tenantID: "default" });
      await openPage(page, "Groups");

      const table = page.getByTestId("groups-table");
      await expect(table.getByRole("cell", { name: "own-group", exact: true })).toBeVisible();
      await expect(table).not.toContainText("other-group");
      await expect(page.getByTestId("groups-tenant")).toHaveCount(0);

      await page.getByTestId("groups-create").click();
      await page.getByTestId("group-name").fill("fresh-group");
      await page.getByTestId("group-save").click();
      await expect(table.getByRole("cell", { name: "fresh-group", exact: true })).toBeVisible();
      await expectOwnTenantOnly(page);
    });

    test("a group that is not listed points to a refresh only", async ({ page }) => {
      await page.goto("/#/access/groups?sheet=group-gone");
      const missing = page.getByTestId("group-detail-missing");
      await expect(missing).toContainText("Refresh the list", { timeout: LOAD_TIMEOUT });
      await expect(missing).not.toContainText("tenant above");
    });
  });

  test.describe("edit", () => {
    test("a user's tenant is text, not a control", async ({ page }) => {
      await seed(page, "user", { username: "dana", tenant_id: OWN });
      await openPage(page, "Users");
      await openRecord(page, "dana");
      await expect(page.getByTestId("user-tenant")).toContainText(OWN);
      await expect(page.locator("#user-detail-tenant")).toHaveCount(0);
      await expect(page.getByRole("combobox")).toHaveCount(0);
    });

    test("a role's tenant is text, not a control", async ({ page }) => {
      await seed(page, "role", { name: "auditor", tenantId: OWN });
      await openPage(page, "Roles");
      await openRecord(page, "auditor");
      await expect(page.getByTestId("role-tenant")).toContainText(OWN);
      await expect(page.locator("#role-detail-tenant")).toHaveCount(0);
      await expect(page.getByRole("combobox")).toHaveCount(0);
    });

    test("a group's tenant is text, not a control", async ({ page }) => {
      await seed(page, "group", { name: "operators", tenantID: OWN });
      await openPage(page, "Groups");
      await page.getByRole("cell", { name: "operators", exact: true }).click();
      const tenant = page.getByTestId("group-detail-sheet").getByTestId("group-tenant");
      await expect(tenant).toContainText(OWN);
      await expect(tenant.locator("xpath=self::select")).toHaveCount(0);
    });
  });

  test.describe("side lists", () => {
    const REFUSED = "rbac: list refused";

    test("a user loads when the database list is refused", async ({ page }) => {
      await seed(page, "user", { username: "dana", email: "dana@example.com", tenant_id: OWN });
      await openPage(page, "Users");
      await injectError(page, "DatabaseBinding.List", REFUSED);
      await openRecord(page, "dana");
      await expect(page.getByPlaceholder("Enter username")).toHaveValue("dana");
      await expect(page.getByTestId("user-email")).toHaveValue("dana@example.com");
      await expect(page.getByTestId("user-databases-note")).toContainText(REFUSED);
    });

    test("a user loads when the role list is refused too, and says so", async ({ page }) => {
      const roleId = await seed(page, "role", { name: "auditor", tenantId: OWN });
      const userId = await seed(page, "user", { username: "dana", tenant_id: OWN });
      await assignRole(page, userId, roleId);
      await openPage(page, "Users");
      await injectError(page, "DatabaseBinding.List", REFUSED);
      await injectError(page, "RoleBinding.List", REFUSED);
      await openRecord(page, "dana");
      await expect(page.getByPlaceholder("Enter username")).toHaveValue("dana");
      await expect(page.getByTestId("user-roles-note")).toContainText(
        "The roles could not be listed",
      );

      // A save never sends role ids, so the unlisted roles stay assigned.
      await page.getByTestId("user-name").fill("Dana D");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText('User "dana" updated')).toBeVisible();
      const [update] = await calls(page, "UserBinding.Update");
      expect(update.role_ids).toBeUndefined();
    });

    test("the create form stays usable when both lists are refused", async ({ page }) => {
      await openPage(page, "Users");
      await injectError(page, "DatabaseBinding.List", REFUSED);
      await injectError(page, "RoleBinding.List", REFUSED);
      await page.getByRole("button", { name: "Create User" }).click();
      await expect(page.getByTestId("user-roles-note")).toBeVisible();
      await page.getByPlaceholder("Enter username").fill("erin");
      await page.getByRole("button", { name: "Create", exact: true }).click();
      await expect(page.getByText('User "erin" created')).toBeVisible();
    });

    test("a user that cannot be loaded shows the error and offers no Save", async ({ page }) => {
      await seed(page, "user", { username: "dana", tenant_id: OWN });
      await openPage(page, "Users");
      await injectError(page, "UserBinding.Get", "user: read refused");
      await openRecord(page, "dana");
      await expect(page.getByTestId("user-load-error")).toContainText("user: read refused");
      await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
      expect(await calls(page, "UserBinding.Update")).toEqual([]);
    });

    test("a role saved while the database list is refused keeps its permissions", async ({
      page,
    }) => {
      await seed(page, "role", { name: "auditor", tenantId: OWN, permissions: ["kv:read"] });
      await openPage(page, "Roles");
      await injectError(page, "DatabaseBinding.List", REFUSED);
      await openRecord(page, "auditor");
      await page.getByPlaceholder("Enter role name").fill("auditor-2");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText('Role "auditor-2" updated')).toBeVisible();
      const updates = await calls(page, "RoleBinding.Update");
      expect(updates.map((u) => u.permissions)).toEqual([["kv:read"]]);
    });

    test("a role that cannot be loaded shows the error and offers no Save", async ({ page }) => {
      await seed(page, "role", { name: "auditor", tenantId: OWN, permissions: ["kv:read"] });
      await openPage(page, "Roles");
      await injectError(page, "RoleBinding.Get", "role: read refused");
      await openRecord(page, "auditor");
      await expect(page.getByTestId("role-load-error")).toContainText("role: read refused");
      await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
      expect(await calls(page, "RoleBinding.Update")).toEqual([]);
    });
  });

  test.describe("database access summary", () => {
    const REFUSED = "rbac: list refused";

    test.use({
      mockState: {
        ...secondLaunchEmbeddedState,
        tenants: [{ id: OWN, name: "System" }],
        callerTenant: OWN,
        databases: [{ name: "orders", backend: "pebble", status: "open" }],
      },
    });

    test("claims no access when only the role list is refused", async ({ page }) => {
      await seed(page, "user", { username: "dana", tenant_id: OWN });
      await openPage(page, "Users");
      await injectError(page, "RoleBinding.List", REFUSED);
      await openRecord(page, "dana");
      const summary = page.getByTestId("user-database-access");
      await expect(summary).toContainText("Database access is not known.");
      await expect(summary).toContainText(REFUSED);
      await expect(summary).not.toContainText("orders");
    });

    test("counts a role the server lists on its second page", async ({ page }) => {
      await seed(page, "role", { name: "first", tenantId: OWN, permissions: [] });
      const roleId = await seed(page, "role", {
        name: "reader",
        tenantId: OWN,
        permissions: ["*"],
      });
      await assignRole(page, await seed(page, "user", { username: "dana", tenant_id: OWN }), roleId);
      await pageRolesByOne(page);
      await openPage(page, "Users");
      await openRecord(page, "dana");
      await expect(page.getByTestId("user-role-reader")).toBeChecked();
      const summary = page.getByTestId("user-database-access");
      await expect(summary).toContainText("orders");
      await expect(summary).not.toContainText("No database access.");
    });

    test("claims no access for a role on a later page that names no database", async ({ page }) => {
      await seed(page, "role", { name: "first", tenantId: OWN, permissions: [] });
      const roleId = await seed(page, "role", {
        name: "tenant-lister",
        tenantId: OWN,
        permissions: ["tenants:list"],
      });
      await assignRole(page, await seed(page, "user", { username: "dana", tenant_id: OWN }), roleId);
      await pageRolesByOne(page);
      await openPage(page, "Users");
      await openRecord(page, "dana");
      await expect(page.getByTestId("user-role-tenant-lister")).toBeChecked();
      const summary = page.getByTestId("user-database-access");
      await expect(summary).toContainText("Database access is not known.");
      await expect(summary).toContainText('"tenant-lister"');
      await expect(summary).toContainText("Authorize page");
      await expect(summary).not.toContainText("orders");
      await expect(summary).not.toContainText("No database access.");
    });

    test("claims no access when the second page of roles is refused", async ({ page }) => {
      await seed(page, "role", { name: "first", tenantId: OWN, permissions: [] });
      const roleId = await seed(page, "role", {
        name: "reader",
        tenantId: OWN,
        permissions: ["kv:read"],
      });
      await assignRole(page, await seed(page, "user", { username: "dana", tenant_id: OWN }), roleId);
      await pageRolesByOne(page, 2);
      await openPage(page, "Users");
      await openRecord(page, "dana");
      const summary = page.getByTestId("user-database-access");
      await expect(summary).toContainText("Database access is not known.");
      await expect(summary).not.toContainText("No database access.");
      await expect(page.getByTestId("user-roles-note")).toContainText("role: page 2 refused");
      // The roles that were listed can still be assigned.
      await expect(page.getByTestId("user-role-first")).toBeVisible();

      // Once the server answers again, the rest is read from the refused page.
      await pageRolesByOne(page);
      const before = (await calls(page, "RoleBinding.List")).length;
      await page.getByTestId("user-roles-more").click();
      await expect(page.getByTestId("user-role-reader")).toBeChecked();
      await expect(page.getByTestId("user-role-first")).toHaveCount(1);
      await expect(page.getByTestId("user-roles-note")).toHaveCount(0);
      await expect(page.getByTestId("user-roles-more")).toHaveCount(0);
      const pages = (await calls(page, "RoleBinding.List")).slice(before).map((c) => c.page);
      expect(pages).toEqual([2]);
    });

    test("says that a very long role list is incomplete and loads the rest", async ({ page }) => {
      await page.evaluate(async (tenantId) => {
        const { raw } = (window as unknown as Record<string, unknown>).__OWN_TENANT__ as {
          raw: { role: { Create: (r: unknown) => Promise<unknown> } };
        };
        // One more role than the 100 pages of one role that a read takes.
        for (let i = 1; i <= 101; i++) {
          await raw.role.Create({ name: `role-${i}`, tenantId, permissions: [] });
        }
      }, OWN);
      await seed(page, "user", { username: "dana", tenant_id: OWN });
      await openPage(page, "Users");
      await pageRolesByOne(page);
      await openRecord(page, "dana");
      const boxes = page.locator('input[data-testid^="user-role-"]');
      await expect(boxes).toHaveCount(100);
      await expect(page.getByTestId("user-roles-note")).toContainText(
        "The list of roles is incomplete",
      );
      await expect(page.getByTestId("user-database-access")).toContainText(
        "Database access is not known.",
      );

      await page.getByTestId("user-roles-more").click();
      await expect(boxes).toHaveCount(101);
      await expect(page.getByTestId("user-roles-note")).toHaveCount(0);
      await expect(page.getByTestId("user-roles-more")).toHaveCount(0);
      await expect(page.getByTestId("user-database-access")).toContainText("No database access.");
    });

    test("claims no access when a role of the user is not listed", async ({ page }) => {
      const userId = await seed(page, "user", { username: "dana", tenant_id: OWN });
      await assignRole(page, userId, await seed(page, "role", { name: "gone", tenantId: "default" }));
      await openPage(page, "Users");
      await openRecord(page, "dana");
      const summary = page.getByTestId("user-database-access");
      await expect(summary).toContainText("Database access is not known.");
      await expect(summary).not.toContainText("No database access.");
    });

    test("follows the permissions of the selected roles", async ({ page }) => {
      await seed(page, "role", { name: "empty-role", tenantId: OWN, permissions: [] });
      await seed(page, "role", { name: "reader", tenantId: OWN, permissions: ["kv:read"] });
      await seed(page, "role", { name: "everything", tenantId: OWN, permissions: ["*"] });
      await openPage(page, "Users");
      await page.getByRole("button", { name: "Create User" }).click();
      const summary = page.getByTestId("user-database-access");
      await expect(summary).toContainText("No database access.");
      await expect(summary).not.toContainText("orders");

      await page.getByTestId("user-role-empty-role").check();
      await expect(summary).toContainText("No database access.");
      await expect(summary).not.toContainText("orders");

      // A permission that names no database does not say which it reaches.
      await page.getByTestId("user-role-reader").check();
      await expect(summary).toContainText("Database access is not known.");
      await expect(summary).not.toContainText("orders");
      await expect(summary).not.toContainText("No database access.");

      // The wildcard reaches every database, whatever the other roles say.
      await page.getByTestId("user-role-everything").check();
      await expect(summary).toContainText("orders");
      await expect(summary).not.toContainText("Database access is not known.");
    });
  });

  test.describe("clearing a stored value", () => {
    const CANNOT_CLEAR = "The server cannot clear this. Enter a value.";

    for (const field of ["email", "name"] as const) {
      test(`clearing a stored ${field} is refused on the field, with no update`, async ({
        page,
      }) => {
        await seed(page, "user", {
          username: "dana",
          email: "dana@example.com",
          name: "Dana D",
          tenant_id: OWN,
        });
        await openPage(page, "Users");
        await openRecord(page, "dana");
        const input = page.getByTestId(`user-${field}`);
        await expect(input).not.toHaveValue("");
        await input.fill("  ");
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await expect(page.getByTestId(`user-${field}-error`)).toHaveText(CANNOT_CLEAR);
        await expect(input).toHaveAttribute("aria-invalid", "true");
        await expect(input).toHaveAccessibleDescription(CANNOT_CLEAR);
        expect(await calls(page, "UserBinding.Update")).toEqual([]);

        await input.fill(field === "email" ? "d@example.com" : "D");
        await expect(page.getByTestId(`user-${field}-error`)).toHaveCount(0);
        await page.getByRole("button", { name: "Save", exact: true }).click();
        await expect(page.getByText('User "dana" updated')).toBeVisible();
      });
    }

    test("a user whose email and name were already blank still saves", async ({ page }) => {
      await seed(page, "user", { username: "dana", tenant_id: OWN });
      await openPage(page, "Users");
      await openRecord(page, "dana");
      await expect(page.getByTestId("user-email")).toHaveValue("");
      await expect(page.getByTestId("user-name")).toHaveValue("");
      await page.getByPlaceholder("Enter username").fill("dana-2");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText('User "dana-2" updated')).toBeVisible();
    });
  });

  test.describe("built-in role", () => {
    const NOTE = "Built-in roles cannot be changed";

    // One listed database, so the form has a scope to choose.
    test.use({
      mockState: {
        ...secondLaunchEmbeddedState,
        tenants: [{ id: OWN, name: "System" }],
        callerTenant: OWN,
        databases: [{ name: "orders", backend: "pebble", status: "open" }],
      },
    });

    test("shows its permissions, with no active picker and no Save", async ({ page }) => {
      await seed(page, "role", {
        name: "builtin-reader",
        tenantId: OWN,
        permissions: ["kv:read", "*"],
        system: true,
      });
      await openPage(page, "Roles");
      await openRecord(page, "builtin-reader");

      await expect(page.getByTestId("role-builtin-note")).toContainText(NOTE);
      await expect(page.getByText("2 selected", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Select all" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "Clear", exact: true })).toBeDisabled();

      await page.getByText("Read keys", { exact: true }).click();
      const held = page.getByRole("checkbox", { name: "kv:read", exact: true });
      await expect(held).toBeVisible();
      await expect(held).toBeChecked();

      // The catalog does not list the wildcard; it is shown, not only counted.
      const wildcard = page.getByRole("checkbox", { name: "*", exact: true });
      await expect(wildcard).toBeVisible();
      await expect(wildcard).toBeChecked();

      // Every box: the catalog's group, both categories and both rows, the
      // wildcard with its group and category, and the scope.
      await expect(page.getByRole("heading", { name: "Database Scope" })).toBeVisible();
      await expect(page.locator('main input[type="checkbox"]')).toHaveCount(9);
      await expect(page.locator('main input[type="checkbox"]:enabled')).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
      expect(await calls(page, "RoleBinding.Update")).toEqual([]);
    });

    test("the filter finds a permission the catalog does not list", async ({ page }) => {
      await seed(page, "role", {
        name: "builtin-reader",
        tenantId: OWN,
        permissions: ["kv:read", "*"],
        system: true,
      });
      await openPage(page, "Roles");
      await openRecord(page, "builtin-reader");
      const filter = page.getByPlaceholder("Filter permissions…");
      await filter.fill("*");
      await expect(page.getByRole("checkbox", { name: "*", exact: true })).toBeVisible();
      await expect(page.getByText("Read keys", { exact: true })).toHaveCount(0);
      await filter.fill("kv:read");
      await expect(page.getByText("Read keys", { exact: true })).toBeVisible();
      await expect(page.getByRole("checkbox", { name: "*", exact: true })).toHaveCount(0);
    });

    test("a custom role still changes and saves", async ({ page }) => {
      await seed(page, "role", { name: "auditor", tenantId: OWN, permissions: ["kv:read"] });
      await openPage(page, "Roles");
      await openRecord(page, "auditor");
      await expect(page.getByTestId("role-builtin-note")).toHaveCount(0);
      await page.getByText("Write keys", { exact: true }).click();
      await page.getByRole("checkbox", { name: "kv:write", exact: true }).check();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText('Role "auditor" updated')).toBeVisible();
      const updates = await calls(page, "RoleBinding.Update");
      expect(updates.map((u) => u.permissions)).toEqual([["kv:read", "kv:write"]]);
    });
  });

  test("the permission filter ignores spaces around the text", async ({ page }) => {
    await openPage(page, "Roles");
    await page.getByRole("button", { name: "Create Role" }).click();
    await page.getByPlaceholder("Filter permissions…").fill(" kv:read ");
    await page.getByText("Read keys", { exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "kv:read", exact: true })).toBeVisible();
    await expect(page.getByText("Write keys", { exact: true })).toHaveCount(0);
  });
});
