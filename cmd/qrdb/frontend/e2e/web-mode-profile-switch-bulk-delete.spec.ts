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
 * Regression test: a bulk delete running when the user switches servers
 * sends no further deletes (#1478, Codex round 1 on #1606).
 *
 * In browser mode every workspace client derives from the shared RestClient,
 * which a profile connect retargets in place. A bulk delete awaiting its
 * first DELETE used to carry on after the switch, so the remaining keys
 * listed on This Server (A) were deleted on the Second server (B).
 *
 * Driven through the bundled UI only: the user selects both of A's keys and
 * deletes them; A holds the first DELETE; the user clicks Second, then A
 * answers. Exactly one DELETE reaches A and none reaches B.
 *
 * The same holds for the bulk delete of the Tenants page, where the second
 * server can have tenants of the same names. A switch away and back stops it
 * too: the batch belongs to the connection its rows were loaded from. While a
 * switch is under way the old server's page is closed.
 */
import { webTest as test, expect } from "./fixtures/web-mode-mock.ts";
import type { Page, Route } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;
const SECOND = "https://second-server.test:9443";
const PROFILES_KEY = "qrdb:profiles:v1";
const ACTIVE_KEY = "qrdb:active-profile:v1";
const UNPREFIXED = /^\/(health|healthz|livez|readyz|ready|version)$/;
const CORS = { "access-control-allow-origin": "*" };

function json(route: Route, body: unknown): Promise<void> {
  return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify(body) });
}

/** A gate the test opens to release a held response. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open = (): void => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

/** Answers every /v1 and unprefixed startup call to origin as a healthy server listing databases. */
async function mockServer(page: Page, origin: string, databases: unknown[]): Promise<void> {
  await page.route(
    (url) => url.origin === origin && (url.pathname.startsWith("/v1/") || UNPREFIXED.test(url.pathname)),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      let body: unknown = { sealed: false, initialized: true };
      if (path.includes("database")) body = { databases };
      if (path.includes("health")) body = { status: "ok" };
      await json(route, body);
    },
  );
}

/** Records every request B receives, answers its preflights and leaves the rest to the earlier handlers. */
async function recordSecond(page: Page, requests: string[]): Promise<void> {
  await page.route(`${SECOND}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: {
          ...CORS,
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
        },
      });
      return;
    }
    requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
    await route.fallback();
  });
}

/** Persists the built-in profile (A, the page origin) and SECOND (B), A active. */
async function saveProfiles(page: Page, pageOrigin: string): Promise<void> {
  const profiles = [
    {
      id: "self",
      name: "This Server",
      type: "external",
      external: { transport: "rest", address: pageOrigin },
      builtin: true,
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "second",
      name: "Second",
      type: "external",
      external: { transport: "rest", address: SECOND },
      createdAt: "2026-01-01T00:00:00Z",
    },
  ];
  await page.addInitScript(
    ({ key, activeKey, value }) => {
      localStorage.setItem(key, value);
      localStorage.setItem(activeKey, "self");
    },
    { key: PROFILES_KEY, activeKey: ACTIVE_KEY, value: JSON.stringify(profiles) },
  );
}

test("a bulk delete held on A sends nothing to B after a profile switch", async ({ page, baseURL }) => {
  const pageOrigin = new URL(baseURL ?? "http://127.0.0.1:5173").origin;
  const secondRequests: string[] = [];
  const aDeleteRequests: string[] = [];

  await mockServer(page, pageOrigin, [{ name: "system", backend: "pebble", status: "open" }]);
  await mockServer(page, SECOND, []);
  // A serves two keys and holds its first DELETE until the gate opens.
  const held = gate();
  await page.route(
    (url) => url.origin === pageOrigin && (url.pathname === "/kv" || url.pathname.startsWith("/kv/")),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "DELETE") {
        aDeleteRequests.push(path);
        if (aDeleteRequests.length === 1) await held.wait;
        await route.fulfill({ status: 204, headers: CORS });
        return;
      }
      if (path === "/kv/scan") {
        await json(route, { pairs: { "bulk/a": "MQ==", "bulk/b": "Mg==" } });
        return;
      }
      if (path === "/kv/revision") {
        await json(route, { revision: 7 });
        return;
      }
      await route.fallback();
    },
  );
  await recordSecond(page, secondRequests);
  await saveProfiles(page, pageOrigin);

  // A: open the system database's KV explorer and delete both keys.
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  const aside = page.locator("aside");
  await aside.getByText("system", { exact: true }).first().click();
  await expect(page.getByText("2 entries")).toBeVisible({ timeout: LOAD_TIMEOUT });
  const rowBoxes = page.getByRole("table").locator("tbody").getByRole("checkbox");
  await rowBoxes.nth(0).check();
  await rowBoxes.nth(1).check();
  await page.getByRole("button", { name: "Delete 2 selected" }).click();
  await page.getByTestId("kv-bulk-delete-confirm-confirm").click();
  await expect.poll(() => aDeleteRequests.length, { timeout: LOAD_TIMEOUT }).toBe(1);

  // Switch to B while A's first DELETE is held, then let A answer it.
  await aside.getByText("Second", { exact: true }).first().click();
  await expect(page.locator(".breadcrumbs").getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
  held.open();

  // The loop stops instead of sending the second key anywhere.
  await expect(page.getByText(/Bulk delete stopped after the connection changed/)).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
  expect(aDeleteRequests).toHaveLength(1);
  expect(secondRequests.filter((r) => r.startsWith("DELETE "))).toEqual([]);
});

test("the tenants page closes while the client already points at B", async ({ page, baseURL }) => {
  const pageOrigin = new URL(baseURL ?? "http://127.0.0.1:5173").origin;
  const secondRequests: string[] = [];
  await mockServer(page, pageOrigin, []);
  await mockServer(page, SECOND, []);
  const tenant = { id: "acme", name: "acme", status: "active", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
  await page.route("**/v1/tenants/**", (route) =>
    json(route, route.request().url().includes("/deleted/") ? { tombstones: [] } : { tenants: [tenant], total: 1 }),
  );
  // B's seal status is held: the client points at B, the page still names A.
  const held = gate();
  let reached = 0;
  await page.route(`${SECOND}/**`, async (route) => {
    reached += 1;
    await held.wait;
    await route.fallback();
  });
  await recordSecond(page, secondRequests);
  await saveProfiles(page, pageOrigin);

  await page.goto("/");
  const crumbs = page.locator(".breadcrumbs");
  await expect(crumbs.getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  const aside = page.locator("aside");
  await aside.getByText("Tenants").first().click();
  await page.getByRole("checkbox", { name: "Select row 1", exact: true }).check();
  await page.getByRole("button", { name: "Delete Selected" }).click();
  const confirm = page.getByRole("dialog").filter({ hasText: "Confirm Delete" });
  await expect(confirm).toBeVisible();
  // The dialog covers the page: the switch comes from the server list behind it.
  await aside.getByText("Second", { exact: true }).first().dispatchEvent("click");
  await expect.poll(() => reached, { timeout: LOAD_TIMEOUT }).toBeGreaterThan(0);

  await expect(page.getByTestId("workspace-not-connected")).toBeVisible();
  await expect(confirm).toHaveCount(0);
  held.open();
  await expect(crumbs.getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
  expect(secondRequests.filter((r) => r.startsWith("DELETE "))).toEqual([]);
});

for (const back of [false, true]) {
  test(`a tenant bulk delete held on A stops after a switch ${back ? "to B and back" : "to B"}`, async ({
    page,
    baseURL,
  }) => {
    const pageOrigin = new URL(baseURL ?? "http://127.0.0.1:5173").origin;
    const secondRequests: string[] = [];
    const aDeleteRequests: string[] = [];
    const tenants = ["acme", "globex"].map((id) => ({
      id,
      name: id,
      status: "active",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    }));

    await mockServer(page, pageOrigin, []);
    await mockServer(page, SECOND, []);
    // Both servers list the same names; A holds its first DELETE.
    const held = gate();
    await page.route("**/v1/tenants/**", async (route) => {
      const request = route.request();
      const { origin, pathname } = new URL(request.url());
      if (request.method() === "DELETE") {
        if (origin === pageOrigin) {
          aDeleteRequests.push(pathname);
          if (aDeleteRequests.length === 1) await held.wait;
        }
        await json(route, {});
      } else if (pathname.includes("/deleted/")) {
        await json(route, { tombstones: [] });
      } else {
        await json(route, { tenants, total: tenants.length });
      }
    });
    await recordSecond(page, secondRequests);
    await saveProfiles(page, pageOrigin);

    await page.goto("/");
    const crumbs = page.locator(".breadcrumbs");
    await expect(crumbs.getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
    const aside = page.locator("aside");
    await aside.getByText("Tenants").first().click();
    const table = page.getByRole("grid", { name: "Data table" });
    await table.getByRole("checkbox", { name: "Select row 1", exact: true }).check();
    await table.getByRole("checkbox", { name: "Select row 2", exact: true }).check();
    await page.getByRole("button", { name: "Delete Selected" }).click();
    await page
      .getByRole("dialog")
      .filter({ hasText: "Confirm Delete" })
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect.poll(() => aDeleteRequests.length, { timeout: LOAD_TIMEOUT }).toBe(1);

    await aside.getByText("Second", { exact: true }).first().click();
    await expect(crumbs.getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
    if (back) {
      await aside.getByText("This Server", { exact: true }).first().click();
      await expect(crumbs.getByText("This Server")).toBeVisible({ timeout: LOAD_TIMEOUT });
    }
    held.open();

    await expect(
      page.getByText("Delete stopped because the connection changed: 1 tenant deleted, 1 not deleted."),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(aDeleteRequests).toEqual(["/v1/tenants/acme"]);
    expect(secondRequests.filter((r) => r.startsWith("DELETE "))).toEqual([]);
  });
}
