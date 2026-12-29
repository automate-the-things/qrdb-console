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
 * A server that reports it was built without SQL, MySQL or PostgreSQL is not
 * offered them. Only an explicit `false` restricts: a missing field or a
 * refused capabilities call offers everything.
 */

import {
  test,
  expect,
  secondLaunchEmbeddedState,
  raftClusterState,
  injectError,
  type MockState,
} from "./fixtures/wails-mock.ts";
import { webTest } from "./fixtures/web-mode-mock.ts";
import {
  captureDatabaseCreates,
  capturedDatabaseCreates,
  databaseCreatesSoFar,
} from "./fixtures/database-create-capture.ts";
import type { Locator, Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;
const NO_MYSQL = "This server was built without MySQL support";
const NO_POSTGRESQL = "This server was built without PostgreSQL support";

type ServerFlags = { sql?: boolean; mysql?: boolean; postgresql?: boolean; etcd?: boolean };
/** What the capabilities call answers: these flags, or a refusal. */
type Answer = ServerFlags | "refused";
const NONE: ServerFlags = { sql: false, mysql: false, postgresql: false };

const databases: MockState = {
  ...secondLaunchEmbeddedState,
  databases: [
    { name: "plain", backend: "pebble", status: "open" },
    { name: "served", backend: "pebble", status: "open", protocol: { mysql: true, postgresql: false } },
  ],
};

async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

/**
 * Adds `flags` to the server's capabilities answer, or refuses the call. With
 * `held`, each answer waits for `releaseCapabilities`.
 */
async function serveCapabilities(page: Page, flags: Answer, held = false): Promise<void> {
  await page.evaluate(
    ({ f, hold }) => {
      const w = window as unknown as {
        go: { main: { AdminBinding: { Capabilities: () => Promise<Record<string, unknown>> } } };
        releaseCapabilities?: () => void;
      };
      const gate = hold ? new Promise<void>((resolve) => (w.releaseCapabilities = resolve)) : Promise.resolve();
      const binding = w.go.main.AdminBinding;
      const original = binding.Capabilities;
      binding.Capabilities = async () => {
        const caps = await original();
        await gate;
        if (f === "refused") throw new Error("permission denied");
        return { ...caps, ...f };
      };
    },
    { f: flags, hold: held },
  );
}

async function releaseCapabilities(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { releaseCapabilities: () => void }).releaseCapabilities());
}

async function openWorkspace(page: Page, name: string): Promise<void> {
  await page.getByTestId("rail").getByTitle(name, { exact: true }).click();
  await expect(page.getByRole("tab", { name: "Data", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function openSettings(page: Page, name: string): Promise<void> {
  await openWorkspace(page, name);
  await page.getByRole("tab", { name: "Settings", exact: true }).click();
  await expect(page.getByTestId("db-protocols")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function openDetail(page: Page, name: string): Promise<void> {
  await page.locator('aside button[title="Databases"]').click();
  await page.getByTestId("database-table").getByText(name, { exact: true }).click();
  await expect(page.getByTestId("database-sql-protocols")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function openWizardProtocols(page: Page): Promise<void> {
  await page.locator("aside").getByText("New Database").click();
  await page.locator("#db-name").fill("newdb");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "Storage Backend" })).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "SQL Wire Protocols" })).toBeVisible({ timeout: LOAD_TIMEOUT });
}

/** The two pages with protocol switches: how to open one, and its section. */
const SWITCH_PAGES: {
  title: string;
  open: (page: Page, name: string) => Promise<void>;
  section: string;
  mysql: string;
  postgresql: string;
}[] = [
  {
    title: "database page",
    open: openDetail,
    section: "database-sql-protocols",
    mysql: "database-sql-mysql",
    postgresql: "database-sql-postgresql",
  },
  {
    title: "workspace settings",
    open: openSettings,
    section: "db-protocols",
    mysql: "db-protocol-mysql",
    postgresql: "db-protocol-postgresql",
  },
];

function sqlTab(page: Page): Locator {
  return page.getByRole("tab", { name: "SQL browser" });
}

test.describe("SQL offered by what the server was built with", () => {
  test.use({ mockState: databases });

  for (const p of SWITCH_PAGES) {
    test(`${p.title}: a server without the protocols disables both switches`, async ({ page }) => {
      await openApp(page);
      await serveCapabilities(page, NONE);
      await p.open(page, "plain");
      await expect(page.getByTestId(p.mysql)).toBeDisabled();
      await expect(page.getByTestId(p.postgresql)).toBeDisabled();
      await expect(page.getByTestId(p.section)).toContainText(NO_MYSQL);
      await expect(page.getByTestId(p.section)).toContainText(NO_POSTGRESQL);
    });

    test(`${p.title}: each field decides its own switch`, async ({ page }) => {
      await openApp(page);
      await serveCapabilities(page, { sql: true, mysql: false, postgresql: true });
      await p.open(page, "plain");
      await expect(page.getByTestId(p.mysql)).toBeDisabled();
      await expect(page.getByTestId(p.postgresql)).toBeEnabled();
      await expect(page.getByTestId(p.section)).not.toContainText(NO_POSTGRESQL);
    });

    test(`${p.title}: a protocol that is on can still be turned off`, async ({ page }) => {
      await openApp(page);
      await serveCapabilities(page, NONE);
      await p.open(page, "served");
      await expect(page.getByTestId(p.postgresql)).toBeDisabled();
      await page.getByTestId(p.mysql).click();
      await expect(page.getByText("MySQL disabled")).toBeVisible({ timeout: LOAD_TIMEOUT });
      await expect(page.getByTestId(p.mysql)).toHaveAttribute("aria-checked", "false");
      await expect(page.getByTestId(p.mysql)).toBeDisabled();
    });

    for (const refused of [false, true]) {
      test(`${p.title}: ${refused ? "a refused call" : "an answer without the fields"} restricts nothing`, async ({
        page,
      }) => {
        await openApp(page);
        if (refused) await injectError(page, "AdminBinding.Capabilities", "permission denied");
        await p.open(page, "plain");
        await page.getByTestId(p.postgresql).click();
        await expect(page.getByText("PostgreSQL enabled")).toBeVisible({ timeout: LOAD_TIMEOUT });
        await expect(page.getByTestId(p.mysql)).toBeEnabled();
        await expect(page.getByTestId(p.section)).not.toContainText("built without");
      });
    }
  }

  test("wizard: a server without the protocols disables both checkboxes", async ({ page }) => {
    await openApp(page);
    await serveCapabilities(page, NONE);
    await openWizardProtocols(page);
    const main = page.locator("main");
    await expect(main.getByRole("checkbox", { name: /MySQL/ })).toBeDisabled();
    await expect(main.getByRole("checkbox", { name: /PostgreSQL/ })).toBeDisabled();
    await expect(main).toContainText(NO_MYSQL);
    await expect(main).toContainText(NO_POSTGRESQL);
  });

  test("wizard: a choice the server turns out not to serve is cleared, and the create does not ask for it", async ({
    page,
  }) => {
    await captureDatabaseCreates(page);
    await openApp(page);
    await serveCapabilities(page, { sql: true, mysql: false, postgresql: true }, true);
    await openWizardProtocols(page);
    const main = page.locator("main");
    const mysql = main.getByRole("checkbox", { name: /MySQL/ });
    const postgresql = main.getByRole("checkbox", { name: /PostgreSQL/ });
    await mysql.check();
    await postgresql.check();
    await releaseCapabilities(page);
    await expect(main).toContainText(NO_MYSQL);

    // Nothing is unticked here: the answer alone has to clear the choice.
    const next = page.getByRole("button", { name: "Next" });
    await next.click();
    await expect(page.getByRole("heading", { name: "Database Encryption Barrier" })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await next.click();
    await main.getByRole("button", { name: "Create Database" }).click();
    await expect.poll(async () => (await capturedDatabaseCreates(page)).length).toBe(1);
    const [create] = await capturedDatabaseCreates(page);
    expect(create.protocol).toMatchObject({ mysql: false, postgresql: true });
  });

  test("wizard: an answer that arrives on a later step still clears the choice", async ({ page }) => {
    await captureDatabaseCreates(page);
    await openApp(page);
    await serveCapabilities(page, { sql: true, mysql: false, postgresql: true }, true);
    await openWizardProtocols(page);
    const main = page.locator("main");
    await main.getByRole("checkbox", { name: /MySQL/ }).check();
    await main.getByRole("checkbox", { name: /PostgreSQL/ }).check();
    const next = page.getByRole("button", { name: "Next" });
    await next.click();
    await expect(page.getByRole("heading", { name: "Database Encryption Barrier" })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await next.click();
    const create = main.getByRole("button", { name: "Create Database" });
    await expect(create).toBeVisible();
    await releaseCapabilities(page);
    // Two frames: the released answer has been handled and drawn.
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    );
    await create.click();

    await expect.poll(async () => (await capturedDatabaseCreates(page)).length).toBe(1);
    const [request] = await capturedDatabaseCreates(page);
    expect(request.protocol).toMatchObject({ mysql: false, postgresql: true });
    await expect(page.getByText("MySQL is no longer selected: this server does not support it.")).toBeVisible();
  });

  test("wizard: Create waits for the answer and sends nothing the server does not serve", async ({ page }) => {
    await captureDatabaseCreates(page);
    await openApp(page);
    await serveCapabilities(page, { sql: true, mysql: false, postgresql: true }, true);
    await openWizardProtocols(page);
    const main = page.locator("main");
    await main.getByRole("checkbox", { name: /MySQL/ }).check();
    const next = page.getByRole("button", { name: "Next" });
    await next.click();
    await expect(page.getByRole("heading", { name: "Database Encryption Barrier" })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await next.click();
    await main.getByRole("button", { name: "Create Database" }).click();
    await expect(page.getByRole("heading", { name: "Creating Database" })).toBeVisible();
    await expect(main.getByTestId("db-create-phases")).toBeVisible();
    expect(await databaseCreatesSoFar(page)).toHaveLength(0);

    await releaseCapabilities(page);
    await expect(main.getByRole("alert")).toContainText(
      "The database was not created: this server does not support MySQL.",
    );
    expect(await databaseCreatesSoFar(page)).toHaveLength(0);
  });

  test("wizard: Create sends the protocol once the answer says the server serves it", async ({ page }) => {
    await captureDatabaseCreates(page);
    await openApp(page);
    await serveCapabilities(page, { sql: true, mysql: true, postgresql: true }, true);
    await openWizardProtocols(page);
    const main = page.locator("main");
    await main.getByRole("checkbox", { name: /MySQL/ }).check();
    const next = page.getByRole("button", { name: "Next" });
    await next.click();
    await expect(page.getByRole("heading", { name: "Database Encryption Barrier" })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await next.click();
    await main.getByRole("button", { name: "Create Database" }).click();
    await expect(page.getByRole("heading", { name: "Creating Database" })).toBeVisible();
    await expect(main.getByTestId("db-create-phases")).toBeVisible();
    expect(await databaseCreatesSoFar(page)).toHaveLength(0);

    await releaseCapabilities(page);
    await expect.poll(async () => (await capturedDatabaseCreates(page)).length).toBe(1);
    const [create] = await capturedDatabaseCreates(page);
    expect(create.protocol).toMatchObject({ mysql: true });
  });

  test("wizard: clearing a choice is announced, and only for what was ticked", async ({ page }) => {
    await openApp(page);
    await serveCapabilities(page, NONE, true);
    await openWizardProtocols(page);
    const main = page.locator("main");
    const mysql = main.getByRole("checkbox", { name: /MySQL/ });
    await mysql.check();
    await releaseCapabilities(page);
    await expect(main.getByTestId("db-wizard-sql-cleared")).toHaveText(
      "MySQL was cleared: this server does not support it.",
    );
    await expect(mysql).not.toBeChecked();
    await expect(mysql).toBeDisabled();
  });

  test("wizard: a refused call restricts neither protocol", async ({ page }) => {
    await openApp(page);
    await injectError(page, "AdminBinding.Capabilities", "permission denied");
    await openWizardProtocols(page);
    const main = page.locator("main");
    await main.getByRole("checkbox", { name: /MySQL/ }).check();
    await main.getByRole("checkbox", { name: /PostgreSQL/ }).check();
    await expect(main).not.toContainText("built without");
  });

  test("workspace: the SQL tab goes when the server reports no SQL", async ({ page }) => {
    await openApp(page);
    await serveCapabilities(page, { sql: false }, true);
    await openWorkspace(page, "served");
    // Nothing restricts before the answer.
    await expect(sqlTab(page)).toBeVisible();
    await sqlTab(page).click();

    await releaseCapabilities(page);
    await expect(sqlTab(page)).toHaveCount(0);
    await expect(page.getByTestId("sql-absent")).toBeVisible();
  });

  test("workspace: the SQL tab shows when the server reports SQL", async ({ page }) => {
    await openApp(page);
    await serveCapabilities(page, { sql: true, mysql: false, postgresql: false });
    await openWorkspace(page, "served");
    await expect(page.getByRole("tab", { name: "RAG" })).toBeVisible();
    await expect(sqlTab(page)).toBeVisible();
  });

  test("workspace: a refused call keeps the SQL tab", async ({ page }) => {
    await openApp(page);
    await injectError(page, "AdminBinding.Capabilities", "permission denied");
    await openWorkspace(page, "served");
    await sqlTab(page).click();
    await expect(sqlTab(page)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("sql-absent")).toHaveCount(0);
  });
});

test.describe("Database wizard - etcd choice while the capabilities are unread", () => {
  test.use({ mockState: raftClusterState });

  /**
   * Chooses etcd, then comes back to the Protocols step with `flags` as the
   * capabilities answer, held until `releaseCapabilities`.
   */
  async function returnToProtocols(page: Page, flags: Answer): Promise<{ next: Locator; barrier: Locator }> {
    await captureDatabaseCreates(page);
    await openApp(page);
    await page.locator("aside").getByText("New Database").click();
    await page.locator("#db-name").fill("etcd-db");
    const next = page.getByRole("button", { name: "Next" });
    await next.click();
    await page.locator('input[name="db-storage-backend"][value="raft"]').check();
    await next.click();
    await expect(page.getByRole("heading", { name: "Raft Configuration" })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await next.click();
    await page.getByTestId("db-wizard-etcd-enabled").check();
    await next.click();
    const barrier = page.getByRole("heading", { name: "Database Encryption Barrier" });
    await expect(barrier).toBeVisible({ timeout: LOAD_TIMEOUT });

    await serveCapabilities(page, flags, true);
    await page.locator("main").getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: "Protocols" })).toBeVisible({ timeout: LOAD_TIMEOUT });
    return { next, barrier };
  }

  for (const served of [true, false]) {
    test(`Create waits for the answer when only etcd is chosen, and the server ${served ? "serves" : "does not serve"} it`, async ({
      page,
    }) => {
      const { next, barrier } = await returnToProtocols(page, { etcd: served });
      await next.click();
      await expect(barrier).toBeVisible({ timeout: LOAD_TIMEOUT });
      await next.click();
      const main = page.locator("main");
      await main.getByRole("button", { name: "Create Database" }).click();
      await expect(main.getByTestId("db-create-phases")).toBeVisible();
      expect(await databaseCreatesSoFar(page)).toHaveLength(0);

      await releaseCapabilities(page);
      if (served) {
        await expect.poll(async () => (await capturedDatabaseCreates(page)).length).toBe(1);
        const [create] = await capturedDatabaseCreates(page);
        expect(create.protocol).toMatchObject({ etcd: { enabled: true, listenAddr: "localhost:2379" } });
      } else {
        await expect(main.getByRole("alert")).toContainText(
          "The database was not created: this server does not support etcd.",
        );
        expect(await databaseCreatesSoFar(page)).toHaveLength(0);
      }
    });
  }

  test("an answer without etcd after Next takes etcd out of the new database", async ({ page }) => {
    const { next, barrier } = await returnToProtocols(page, { etcd: false });
    await next.click();
    await expect(barrier).toBeVisible({ timeout: LOAD_TIMEOUT });
    await releaseCapabilities(page);
    await expect(page.getByText("etcd is no longer selected: this server does not support it.")).toBeVisible();
    await next.click();
    await page.locator("main").getByRole("button", { name: "Create Database" }).click();

    await expect.poll(async () => (await capturedDatabaseCreates(page)).length).toBe(1);
    const [create] = await capturedDatabaseCreates(page);
    expect(create.protocol ?? {}).not.toHaveProperty("etcd");
  });

  test("a refused call after Next takes etcd out of the new database", async ({ page }) => {
    const { next, barrier } = await returnToProtocols(page, "refused");
    await next.click();
    await expect(barrier).toBeVisible({ timeout: LOAD_TIMEOUT });
    await releaseCapabilities(page);
    await expect(
      page.getByText("etcd is no longer selected: the server's capabilities could not be read."),
    ).toBeVisible();
    await next.click();
    await page.locator("main").getByRole("button", { name: "Create Database" }).click();

    await expect.poll(async () => (await capturedDatabaseCreates(page)).length).toBe(1);
    const [create] = await capturedDatabaseCreates(page);
    expect(create.protocol ?? {}).not.toHaveProperty("etcd");
  });

  test("a failure of an earlier visit leaves the choice of the latest visit", async ({ page }) => {
    const { next, barrier } = await returnToProtocols(page, "refused");
    // The held visit is left; the next one is answered at once, with etcd.
    await page.locator("main").getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: "Raft Configuration" })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await page.evaluate(() => {
      const w = window as unknown as {
        go: { main: { AdminBinding: { Capabilities: () => Promise<Record<string, unknown>> } } };
      };
      w.go.main.AdminBinding.Capabilities = async () => ({ etcd: true });
    });
    await next.click();
    await page.getByTestId("db-wizard-etcd-enabled").check();
    await next.click();
    await expect(barrier).toBeVisible({ timeout: LOAD_TIMEOUT });
    await releaseCapabilities(page);
    await page.evaluate(
      () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    );
    await expect(page.getByText("etcd is no longer selected")).toHaveCount(0);
    await next.click();
    await page.locator("main").getByRole("button", { name: "Create Database" }).click();

    await expect.poll(async () => (await capturedDatabaseCreates(page)).length).toBe(1);
    const [create] = await capturedDatabaseCreates(page);
    expect(create.protocol).toMatchObject({ etcd: { enabled: true } });
  });

  test("an answer without etcd on the step clears the choice and says so", async ({ page }) => {
    await returnToProtocols(page, { etcd: false });
    await releaseCapabilities(page);
    await expect(page.getByTestId("db-wizard-sql-cleared")).toHaveText(
      "etcd was cleared: this server does not support it.",
    );
    await expect(page.getByTestId("db-wizard-etcd-enabled")).toHaveCount(0);
  });
});

webTest.describe("SQL offered by what the server was built with (REST)", () => {
  webTest.use({
    webMockState: {
      sealStatus: {
        sealed: false,
        initialized: true,
        strategy: "none",
        hardware_backed: false,
        initialized_at: "2026-01-01T00:00:00Z",
      },
      databases: [{ name: "served", backend: "pebble", status: "open", protocol: { mysql: true, postgresql: false } }],
    },
  });

  webTest("the server's false hides the SQL tab and disables the switch that is off", async ({ page }) => {
    await page.route("**/capabilities", (route) =>
      route.fulfill({ json: { kv: true, mvcc: true, etcd: true, sql: false, mysql: false, postgresql: false } }),
    );
    // The workspace opens on the KV explorer.
    await page.route("**/kv/scan**", (route) => route.fulfill({ json: { kvs: [], more: false } }));
    await page.route("**/kv/revision**", (route) => route.fulfill({ json: { revision: 1 } }));
    // The Settings tab reads the compaction policy from the database's record.
    await page.route("**/v1/databases/served", (route) =>
      route.fulfill({
        json: { name: "served", backend: "pebble", status: "open", protocol: { mysql: true, postgresql: false } },
      }),
    );
    await page.goto("/");
    await openSettings(page, "served");
    await expect(page.getByTestId("db-protocol-postgresql")).toBeDisabled({ timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("db-protocol-mysql")).toBeEnabled();
    await expect(sqlTab(page)).toHaveCount(0);
  });
});
