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
 * What the admin database page changes shows at once everywhere else: a
 * dropped database leaves the navigation and the workspace, and the SQL tab
 * follows the wire protocol switches.
 */

import {
  test,
  expect,
  secondLaunchEmbeddedState,
  injectError,
  type MockState,
} from "./fixtures/wails-mock.ts";
import { webTest } from "./fixtures/web-mode-mock.ts";
import type { Locator, Page, Route } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;

const twoDatabases: MockState = {
  ...secondLaunchEmbeddedState,
  databases: [
    { name: "orders", backend: "pebble", status: "open" },
    { name: "stock", backend: "pebble", status: "open" },
  ],
};

async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

function railEntry(page: Page, name: string): Locator {
  return page.getByTestId("rail").getByTitle(name, { exact: true });
}

/** Opens a database's workspace from the rail and returns its address. */
async function openWorkspace(page: Page, name: string): Promise<string> {
  await railEntry(page, name).click();
  await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
  return new URL(page.url()).hash;
}

/** Opens a database's admin page through the Databases list. */
async function openDetail(page: Page, name: string): Promise<Locator> {
  await page.locator('aside button[title="Databases"]').click();
  const main = page.locator("main");
  await main.getByTestId("database-table").getByText(name, { exact: true }).click();
  await expect(main.getByTestId("database-info")).toBeVisible({ timeout: LOAD_TIMEOUT });
  return main;
}

/** Goes back to the list: an open detail page would reopen on the next visit. */
async function leaveDetail(page: Page): Promise<void> {
  await page.getByTestId("database-detail").getByRole("button", { name: "Databases" }).click();
  await expect(page).not.toHaveURL(/sheet=/);
}

async function drop(page: Page): Promise<void> {
  await page.getByTestId("database-drop").click();
  await page.getByTestId("database-drop-confirm-confirm").click();
}

/** Clicks a switch whose change the server refuses: it stays off and usable. */
async function refuseProtocolChange(page: Page, toggle: Locator): Promise<void> {
  const reason = `refused ${String(await toggle.getAttribute("data-testid"))}`;
  await injectError(page, "DatabaseBinding.UpdateProtocol", reason);
  await toggle.click();
  await expect(page.getByText(reason)).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
}

test.describe("A scale answer that is older than another change", () => {
  test.use({
    mockState: {
      ...secondLaunchEmbeddedState,
      databases: [
        {
          name: "orders",
          backend: "raft",
          status: "open",
          replicas: 1,
          protocol: { mysql: false, postgresql: false },
        },
      ],
    },
  });

  test("keeps the MySQL switch and the SQL tab", async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const w = window as unknown as {
        go: { main: { DatabaseBinding: { Scale: (name: string, n: number) => Promise<unknown> } } };
        releaseScale: () => void;
      };
      const gate = new Promise<void>((resolve) => (w.releaseScale = resolve));
      w.go.main.DatabaseBinding.Scale = async (name, replicas) => {
        await gate;
        const protocol = { mysql: false, postgresql: false };
        return { name, backend: "raft", status: "open", replicas, protocol };
      };
    });
    const main = await openDetail(page, "orders");
    await page.getByLabel("Target replicas").fill("3");
    await page.getByRole("button", { name: "Scale replicas" }).click();
    await main.getByTestId("database-sql-mysql").click();
    await expect(page.getByText("MySQL enabled")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await page.evaluate(() => (window as unknown as { releaseScale: () => void }).releaseScale());
    await expect(page.getByText('Database "orders" scaled to 3 replicas')).toBeVisible({ timeout: LOAD_TIMEOUT });

    await expect(main.getByTestId("database-protocols")).toContainText("MySQL on");
    await expect(main.getByTestId("database-replication")).toContainText("Current replication factor: 3");
    await openWorkspace(page, "orders");
    await expect(page.getByRole("tab", { name: "SQL browser" })).toBeVisible();
  });
});

test.describe("Database state shared with the navigation and the workspace", () => {
  test.use({ mockState: twoDatabases });

  test("a dropped database leaves the rail and the workspace without a reload", async ({ page }) => {
    await openApp(page);
    const workspace = await openWorkspace(page, "orders");
    await openDetail(page, "orders");
    await drop(page);

    await expect(page.getByText('Database "orders" dropped')).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(railEntry(page, "orders")).toHaveCount(0);
    await expect(railEntry(page, "stock")).toBeVisible();

    await page.evaluate((hash) => {
      location.hash = hash;
    }, workspace);
    await expect(page.locator("main").getByText("Database Not Found")).toBeVisible({ timeout: LOAD_TIMEOUT });
  });

  test("a dropped database leaves the list when the list cannot be read again", async ({ page }) => {
    await openApp(page);
    await openDetail(page, "orders");
    await injectError(page, "DatabaseBinding.List", "list refused");
    await drop(page);

    await expect(page.getByTestId("database-list-error")).toBeVisible({ timeout: LOAD_TIMEOUT });
    const table = page.getByTestId("database-table");
    await expect(table.getByText("stock", { exact: true })).toBeVisible();
    await expect(table.getByText("orders", { exact: true })).toHaveCount(0);
  });

  test("a late drop answer leaves another database's page open", async ({ page }) => {
    await openApp(page);
    await openDetail(page, "orders");
    await page.evaluate(() => {
      const w = window as unknown as {
        go: { main: { DatabaseBinding: { Drop: (...args: unknown[]) => Promise<unknown> } } };
        releaseDrop: () => void;
      };
      const binding = w.go.main.DatabaseBinding;
      const original = binding.Drop;
      const gate = new Promise<void>((resolve) => (w.releaseDrop = resolve));
      binding.Drop = async (...args) => {
        const answer = await original(...args);
        await gate;
        return answer;
      };
    });
    await drop(page);
    // The browser's Back: it works while the busy confirm dialog covers the page.
    await page.goBack();
    await expect(page.getByTestId("database-detail")).toHaveCount(0);
    await openDetail(page, "stock");
    await page.evaluate(() => (window as unknown as { releaseDrop: () => void }).releaseDrop());

    await expect(page.getByText('Database "orders" dropped')).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page).toHaveURL(/sheet=database-stock/);
    await expect(page.getByTestId("database-info")).toBeVisible();
    await leaveDetail(page);
    await expect(page.getByTestId("database-table").getByText("orders", { exact: true })).toHaveCount(0);
  });

  test("a database whose drop is refused stays in the rail", async ({ page }) => {
    await openApp(page);
    await openDetail(page, "orders");
    await injectError(page, "DatabaseBinding.Drop", "drop refused");
    await drop(page);

    await expect(page.getByText("drop refused")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(railEntry(page, "orders")).toBeVisible();
  });

  test("the SQL tab follows the PostgreSQL switch without a reload", async ({ page }) => {
    await openApp(page);
    const sqlTab = page.getByRole("tab", { name: "SQL browser" });
    await openWorkspace(page, "orders");
    await expect(sqlTab).toHaveCount(0);

    await openDetail(page, "orders");
    await page.getByTestId("database-sql-postgresql").click();
    await expect(page.getByText("PostgreSQL enabled")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await leaveDetail(page);
    await openWorkspace(page, "orders");
    await expect(sqlTab).toBeVisible();

    await openDetail(page, "orders");
    await page.getByTestId("database-sql-postgresql").click();
    await expect(page.getByText("PostgreSQL disabled")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await openWorkspace(page, "orders");
    await expect(sqlTab).toHaveCount(0);
  });

  test("a refused protocol change leaves the database page's switch where it was", async ({ page }) => {
    await openApp(page);
    await openDetail(page, "orders");
    await refuseProtocolChange(page, page.getByTestId("database-sql-mysql"));
    await refuseProtocolChange(page, page.getByTestId("database-sql-postgresql"));
  });

  test("a refused protocol change leaves the workspace settings' switch where it was", async ({ page }) => {
    await openApp(page);
    await openWorkspace(page, "orders");
    await page.getByRole("tab", { name: "Settings", exact: true }).click();
    await refuseProtocolChange(page, page.getByTestId("db-protocol-mysql"));
    await refuseProtocolChange(page, page.getByTestId("db-protocol-postgresql"));
  });
});

const SECOND = "https://second-server.test:9443";
const UNPREFIXED = /^\/(health|healthz|livez|readyz|ready|version)$/;

function answer(route: Route, body: unknown): Promise<void> {
  return route.fulfill({
    json: body,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    },
  });
}

/**
 * Two servers, each with a replicated database "orders" that has no SQL
 * protocol; `extra` adds to its record. The first server's answers to a scale
 * request, to an SQL or etcd change and to the read after a seal say MySQL is
 * on, so a server they do not belong to would show the SQL tab. A change of the
 * first server's "orders", and the read after a seal, is held until `release`.
 */
async function serveTwoServers(
  page: Page,
  first: string,
  extra: Record<string, unknown> = {},
): Promise<{ held: () => number; release: () => void }> {
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let held = 0;
  let sealed = false;
  const orders = {
    name: "orders",
    backend: "pebble",
    status: "open",
    replicas: 1,
    protocol: { mysql: false, postgresql: false },
    ...extra,
  };
  const withMySQL = { ...orders, protocol: { mysql: true, postgresql: false } };
  await page.route("**/capabilities", (route) => answer(route, { kv: true, mvcc: true, etcd: true }));
  await page.route(
    (url) =>
      (url.origin === first || url.origin === SECOND) &&
      (/^\/(v1|kv)\//.test(url.pathname) || UNPREFIXED.test(url.pathname)),
    async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      let body: unknown = { sealed: false, initialized: true };
      if (url.pathname.includes("credentials")) body = { names: [], strategy: "manual" };
      if (url.pathname.includes("health")) body = { status: "ok" };
      if (url.pathname.includes("/kv/scan")) body = { kvs: [], more: false };
      if (url.pathname.includes("/kv/revision")) body = { revision: 1 };
      if (url.pathname.endsWith("/databases/list")) body = { databases: [orders] };
      if (url.pathname.endsWith("/databases/orders")) body = orders;
      if (url.pathname.endsWith("/databases/orders/protocol"))
        body = withMySQL;
      if (url.pathname.endsWith("/databases/orders/etcd")) body = withMySQL;
      if (url.pathname.endsWith("/databases/orders/sql")) body = withMySQL;
      const scaling = url.pathname.endsWith("/databases/orders/scale");
      if (scaling) body = { ...withMySQL, replicas: 3 };
      if (url.pathname.endsWith("/databases/orders/barrier/status"))
        body = { sealed, strategy: "none", hardware_backed: false, initialized_at: "2026-01-01T00:00:00Z" };
      const reread = sealed && url.origin === first && url.pathname.endsWith("/databases/orders");
      if (reread) body = withMySQL;
      if (url.pathname.endsWith("/databases/orders/seal")) sealed = true;
      if (url.origin === first && (method === "DELETE" || method === "PATCH" || scaling || reread)) {
        held += 1;
        await gate;
      }
      await answer(route, body);
    },
  );
  const profile = (id: string, name: string, address: string, builtin: boolean): Record<string, unknown> => ({
    id,
    name,
    type: "external",
    external: { transport: "rest", address },
    builtin,
    createdAt: "2026-01-01T00:00:00Z",
  });
  await page.addInitScript((profiles) => {
    localStorage.setItem("qrdb:profiles:v1", profiles);
    localStorage.setItem("qrdb:active-profile:v1", "self");
  }, JSON.stringify([profile("self", "This Server", first, true), profile("second", "Second", SECOND, false)]));
  return { held: () => held, release };
}

/** Saves another SQL concurrency mode in the open settings. */
async function saveSQLSettings(page: Page): Promise<void> {
  const form = page.getByTestId("db-settings-sql");
  await form.getByRole("combobox").selectOption("pessimistic");
  await form.getByRole("button", { name: "Save SQL settings" }).click();
}

/** Opens the settings of a database in its workspace. */
async function openWorkspaceSettings(page: Page, name: string): Promise<void> {
  await openWorkspace(page, name);
  await page.getByRole("tab", { name: "Settings", exact: true }).click();
  await expect(page.getByTestId("db-protocols")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

/** Leaves the open database page and makes the second server the active one. */
async function switchToSecond(page: Page): Promise<void> {
  // The browser's Back: it works while a busy confirm dialog covers the page.
  await page.goBack();
  await expect(page.getByTestId("database-detail")).toHaveCount(0);
  await page.locator("aside").getByText("Second", { exact: true }).first().click();
  await expect(page.locator(".breadcrumbs").getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(railEntry(page, "orders")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

webTest.describe("A late answer after a switch to another server", () => {
  webTest("a drop leaves the other server's database of the same name alone", async ({ page, baseURL }) => {
    const change = await serveTwoServers(page, new URL(baseURL ?? "http://127.0.0.1:5173").origin);
    await openApp(page);
    await openDetail(page, "orders");
    await drop(page);
    await expect.poll(change.held).toBe(1);
    await switchToSecond(page);
    await openDetail(page, "orders");
    change.release();

    await expect(page.getByText('Database "orders" dropped')).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(railEntry(page, "orders")).toBeVisible();
    await expect(page.getByTestId("database-info")).toBeVisible();
  });

  webTest("a protocol change leaves the other server's database of the same name alone", async ({ page, baseURL }) => {
    const change = await serveTwoServers(page, new URL(baseURL ?? "http://127.0.0.1:5173").origin);
    await openApp(page);
    await openDetail(page, "orders");
    await page.getByTestId("database-sql-mysql").click();
    await expect.poll(change.held).toBe(1);
    await switchToSecond(page);
    await openWorkspace(page, "orders");
    change.release();

    await expect(page.getByText("MySQL enabled")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "SQL browser" })).toHaveCount(0);
  });

  webTest("a scale leaves the other server's database of the same name alone", async ({ page, baseURL }) => {
    const change = await serveTwoServers(page, new URL(baseURL ?? "http://127.0.0.1:5173").origin);
    await openApp(page);
    await openDetail(page, "orders");
    await page.getByLabel("Target replicas").fill("3");
    await page.getByRole("button", { name: "Scale replicas" }).click();
    await expect.poll(change.held).toBe(1);
    await switchToSecond(page);
    await openWorkspace(page, "orders");
    change.release();

    // No page shows the factor the shared list holds: the database page reads
    // its own. src/stores/database.test.ts checks that it stays the second server's.
    await expect(page.getByText('Database "orders" scaled to 3 replicas')).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "SQL browser" })).toHaveCount(0);
  });

  webTest("the read after a seal leaves the other server's database of the same name alone", async ({ page, baseURL }) => {
    const first = new URL(baseURL ?? "http://127.0.0.1:5173").origin;
    const change = await serveTwoServers(page, first, { barrier: { enabled: true, mode: "none" } });
    await openApp(page);
    await openDetail(page, "orders");
    await page.getByTestId("database-seal-button").click();
    await page.getByTestId("database-seal-confirm-confirm").click();
    await expect.poll(change.held).toBe(1);
    await switchToSecond(page);
    await openWorkspace(page, "orders");
    const late = page.waitForResponse((r) => r.url() === `${first}/v1/databases/orders`);
    change.release();
    await (await late).finished();
    // Nothing announces this answer. Two frames: it has been handled and drawn.
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    );

    await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "SQL browser" })).toHaveCount(0);
  });

  webTest("an etcd change leaves the other server's database of the same name alone", async ({ page, baseURL }) => {
    const first = new URL(baseURL ?? "http://127.0.0.1:5173").origin;
    const change = await serveTwoServers(page, first, { backend: "raft" });
    await openApp(page);
    await openDetail(page, "orders");
    const etcd = page.getByTestId("db-settings-etcd");
    await etcd.getByTestId("db-settings-etcd-enabled").click();
    await etcd.getByLabel("Listen address").fill("127.0.0.1:2379");
    await etcd.getByRole("button", { name: "Save etcd listener" }).click();
    await expect.poll(change.held).toBe(1);
    await switchToSecond(page);
    await openWorkspace(page, "orders");
    change.release();

    await expect(page.getByText("etcd listener saved.")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "SQL browser" })).toHaveCount(0);
  });

  webTest("an SQL setting saved on the database page leaves the other server's database of the same name alone", async ({ page, baseURL }) => {
    const change = await serveTwoServers(page, new URL(baseURL ?? "http://127.0.0.1:5173").origin);
    await openApp(page);
    await openDetail(page, "orders");
    await saveSQLSettings(page);
    await expect.poll(change.held).toBe(1);
    await switchToSecond(page);
    await openWorkspace(page, "orders");
    change.release();

    await expect(page.getByText("SQL settings saved")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "SQL browser" })).toHaveCount(0);
  });

  webTest("an SQL setting saved in the workspace leaves the other server's database of the same name alone", async ({ page, baseURL }) => {
    const change = await serveTwoServers(page, new URL(baseURL ?? "http://127.0.0.1:5173").origin);
    await openApp(page);
    await openWorkspaceSettings(page, "orders");
    await saveSQLSettings(page);
    await expect.poll(change.held).toBe(1);
    await switchToSecond(page);
    await openWorkspace(page, "orders");
    change.release();

    await expect(page.getByText("SQL settings saved")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "SQL browser" })).toHaveCount(0);
  });

  webTest("a protocol change in the workspace leaves the other server's database of the same name alone", async ({ page, baseURL }) => {
    const change = await serveTwoServers(page, new URL(baseURL ?? "http://127.0.0.1:5173").origin);
    await openApp(page);
    await openWorkspaceSettings(page, "orders");
    await page.getByTestId("db-protocol-mysql").click();
    await expect.poll(change.held).toBe(1);
    await switchToSecond(page);
    await openWorkspace(page, "orders");
    change.release();

    await expect(page.getByText("MySQL enabled")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "SQL browser" })).toHaveCount(0);
  });
});
