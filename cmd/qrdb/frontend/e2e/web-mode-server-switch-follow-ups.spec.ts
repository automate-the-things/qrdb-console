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
 * Web mode: after a start-up, a refused switch or an unseal, the console shows
 * the server its requests go to, in the state that server is in.
 */

import { webTest as test, expect } from "./fixtures/web-mode-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;
const POLL_MS = 5000;
const SECOND = "https://second-server.test:9443";
const PROFILES_KEY = "qrdb:profiles:v1";
const ACTIVE_KEY = "qrdb:active-profile:v1";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

/** The second server: its barrier, and the paths it was asked for. */
interface MockServer {
  sealed: boolean;
  initialized: boolean;
  /** The HTTP status of a refused seal status read, when it is refused. */
  statusRefusal?: number;
  /** Runs before each health answer. */
  onHealth?: () => Promise<void>;
  requests: string[];
}

/** Answers for the second server as qrdbd does: sealed, its health is 503. */
async function mockSecond(page: Page, state: Partial<MockServer> = {}): Promise<MockServer> {
  const server: MockServer = { sealed: true, initialized: true, requests: [], ...state };
  await page.route(`${SECOND}/**`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(route.request().url()).pathname;
    server.requests.push(path);
    if (path === "/health") {
      await server.onHealth?.();
      return route.fulfill({
        status: server.sealed ? 503 : 200,
        headers: CORS,
        json: { status: server.sealed ? "sealed" : "ok" },
      });
    }
    if (path.endsWith("/barrier/status")) {
      if (server.statusRefusal !== undefined) {
        return route.fulfill({ status: server.statusRefusal, headers: CORS, json: { error: "refused" } });
      }
      return route.fulfill({ headers: CORS, json: { sealed: server.sealed, initialized: server.initialized } });
    }
    if (path.endsWith("/barrier/unseal")) {
      server.sealed = false;
      return route.fulfill({ status: 204, headers: CORS });
    }
    if (server.sealed) return route.fulfill({ status: 503, headers: CORS, json: { error: "sealed" } });
    let body: unknown = {};
    if (path.includes("database")) body = { databases: [{ name: "second_db" }] };
    if (path.includes("credentials")) body = { names: [] };
    return route.fulfill({ headers: CORS, json: body });
  });
  return server;
}

/** Runs fn in another page of the same browser context and origin. */
async function inOtherPage(page: Page, fn: (args: [string, string, string]) => void): Promise<void> {
  const other = await page.context().newPage();
  await other.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<p>other page</p>" }));
  await other.goto("/");
  await other.evaluate(fn, [PROFILES_KEY, ACTIVE_KEY, SECOND] as [string, string, string]);
  await other.close();
}

/** Opens the console on the sealed second server, saved as the active one. */
async function openSealedSecond(page: Page): Promise<void> {
  await inOtherPage(page, ([profiles, active, address]) => {
    localStorage.setItem(profiles, JSON.stringify([
      { id: "second", name: "Second", type: "external", external: { transport: "rest", address } },
    ]));
    localStorage.setItem(active, "second");
  });
  await page.clock.install();
  await page.goto("/");
  await expect(page.locator("#unseal-share")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

test("a server deleted in another tab while the unsealed console starts is not asked any more", async ({ page }) => {
  const second = await mockSecond(page);
  await openSealedSecond(page);

  // The start after the unseal connects first, and the profile goes meanwhile.
  second.onHealth = async () => {
    second.onHealth = undefined;
    await inOtherPage(page, ([profiles, active]) => {
      localStorage.setItem(profiles, "[]");
      localStorage.setItem(active, "");
    });
  };
  second.sealed = false;
  await page.clock.runFor(POLL_MS);

  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  // One server is left, and the breadcrumb names it as plain text.
  await expect(page.getByTestId("scope-switcher").getByText("This Server", { exact: true })).toBeVisible();
  // Everything the shell shows was read from This Server.
  expect(second.requests.filter((path) => path.includes("database"))).toEqual([]);
});

test("the unseal page continues for a user who may not read the seal status", async ({ page }) => {
  const second = await mockSecond(page);
  await openSealedSecond(page);
  const passphrase = page.locator("#unseal-share");
  await passphrase.fill("half typed");
  let healthReads = second.requests.filter((path) => path === "/health").length;
  /** Lets one poll pass and waits until its refused read was followed up. */
  const refusedPoll = async (): Promise<void> => {
    await page.clock.runFor(POLL_MS);
    await expect
      .poll(() => second.requests.filter((path) => path === "/health").length, { timeout: LOAD_TIMEOUT })
      .toBeGreaterThan(healthReads);
    healthReads = second.requests.filter((path) => path === "/health").length;
  };

  // Refused while the server is still sealed: the form stays as it is.
  second.statusRefusal = 403;
  await refusedPoll();
  await refusedPoll();
  await expect(passphrase).toHaveValue("half typed");
  await expect(passphrase).toBeFocused();

  // The share holders met the quorum: the read stays refused, the server serves.
  second.sealed = false;
  await refusedPoll();
  await page.clock.runFor(POLL_MS);
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(page.locator(".breadcrumbs").getByText("Second")).toBeVisible();
});

/** Loads the shell on This Server and adds the second one through the form. */
async function addSecond(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.locator("aside").getByTitle("Add server").first().click();
  const modal = page.locator(".modal-box");
  await modal.getByRole("button", { name: "Server", exact: true }).click();
  await modal.locator("#ext-name").fill("Second");
  await modal.locator("#ext-transport").selectOption("rest");
  await modal.locator("#ext-address").fill(SECOND);
  await modal.getByTestId("add-server-form").getByRole("button", { name: "Connect", exact: true }).click();
}

/** Expects the header to call the active server connected. */
async function expectConnected(page: Page): Promise<void> {
  const badge = page.getByRole("banner").getByText("Connected", { exact: true });
  await expect(badge).toBeVisible({ timeout: LOAD_TIMEOUT });
}

test("adding an uninitialized server leaves This Server connected", async ({ page }) => {
  await mockSecond(page, { initialized: false });
  await addSecond(page);

  await expect(page.getByText("Server needs initialization. Use the CLI: qrdb init")).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
  await expect(page.getByTestId("scope-server")).toContainText("This Server");
  await expectConnected(page);
  await expect(page.getByTestId("workspace-not-connected")).toHaveCount(0);
});

test("a server unsealed in its Seal Manager turns connected and lists its databases", async ({ page }) => {
  await mockSecond(page);
  await addSecond(page);
  const passphrase = page.getByTestId("unseal-passphrase");
  await expect(passphrase).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(page.getByRole("banner").getByText("Disconnected", { exact: true })).toBeVisible();

  await passphrase.fill("correct horse battery staple");
  await passphrase.press("Enter");

  await expectConnected(page);
  await expect(page.getByTestId("rail").getByTitle("second_db")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(page.locator(".breadcrumbs").getByText("Second")).toBeVisible();
});

test("a server unsealed elsewhere turns connected for a user refused its seal status", async ({ page }) => {
  const second = await mockSecond(page);
  await page.clock.install();
  await addSecond(page);
  await expect(page.getByTestId("unseal-passphrase")).toBeVisible({ timeout: LOAD_TIMEOUT });

  second.statusRefusal = 403;
  second.sealed = false;
  await expect(async () => {
    await page.clock.runFor(POLL_MS);
    await expect(page.getByRole("banner").getByText("Connected", { exact: true })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 2 * LOAD_TIMEOUT });
  await expect(page.getByTestId("rail").getByTitle("second_db")).toBeVisible({ timeout: LOAD_TIMEOUT });
});
