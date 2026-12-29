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
 * Web mode: the unseal screen stays with the server it was opened for. The
 * active server is saved in storage every page of the browser shares, so
 * another page can change it while a passphrase is being typed here.
 */

import { webTest as test, expect } from "./fixtures/web-mode-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;
const POLL_MS = 5000;
const FIRST = "https://first-server.test:9443";
const SECOND = "https://second-server.test:9443";
const TYPED = "text for the first server";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

/** A server this page can reach: its barrier and the passphrases sent to it. */
interface MockServer {
  sealed: boolean;
  unseals: string[];
}

/** Answers every call to address as a sealed server; any unseal opens it. */
async function mockServer(page: Page, address: string): Promise<MockServer> {
  const server: MockServer = { sealed: true, unseals: [] };
  await page.route(`${address}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/barrier/unseal")) {
      server.unseals.push(request.postData() ?? "");
      server.sealed = false;
      return route.fulfill({ status: 204, headers: CORS });
    }
    let body: unknown = {};
    if (path.endsWith("/barrier/status")) body = { sealed: server.sealed, initialized: true };
    if (path.includes("database")) body = { databases: [] };
    if (path.includes("credentials")) body = { names: [] };
    if (path.includes("health")) body = { status: "ok" };
    return route.fulfill({ headers: CORS, json: body });
  });
  return server;
}

/** Opens the page on the first server's unseal screen and types there. */
async function typeOnFirst(page: Page): Promise<{ first: MockServer; second: MockServer }> {
  const first = await mockServer(page, FIRST);
  const second = await mockServer(page, SECOND);
  await inOtherPage(page, ([a, b]) => {
    const profile = (id: string, name: string, address: string): object => ({
      id, name, type: "external", external: { transport: "rest", address },
    });
    localStorage.setItem("qrdb:profiles:v1", JSON.stringify([profile("first", "First", a), profile("second", "Second", b)]));
    localStorage.setItem("qrdb:active-profile:v1", "first");
  });
  await page.clock.install();
  await page.goto("/");
  await page.locator("#unseal-share").fill(TYPED, { timeout: LOAD_TIMEOUT });
  return { first, second };
}

/** Runs fn in another page of the same browser context and origin. */
async function inOtherPage(page: Page, fn: (servers: [string, string]) => void): Promise<void> {
  const other = await page.context().newPage();
  await other.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<p>other page</p>" }));
  await other.goto("/");
  await other.evaluate(fn, [FIRST, SECOND] as [string, string]);
  await other.close();
}

/** Makes the second server the active one from another page. */
function activateSecondElsewhere(page: Page): Promise<void> {
  return inOtherPage(page, () => localStorage.setItem("qrdb:active-profile:v1", "second"));
}

/** Expects the app shell, open on the first server. */
async function expectFirstOpen(page: Page): Promise<void> {
  const crumbs = page.locator(".breadcrumbs");
  await expect(crumbs.getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(crumbs.getByText("First")).toBeVisible();
  await expect(page.locator("#unseal-share")).toHaveCount(0);
}

test("the poll opens the first server after another page made the second one active", async ({ page }) => {
  const { first, second } = await typeOnFirst(page);
  await activateSecondElsewhere(page);

  first.sealed = false;
  await page.clock.runFor(POLL_MS);

  await expectFirstOpen(page);
  expect(second.unseals).toEqual([]);
});

test("Check again stays on the first server, and its passphrase goes there only", async ({ page }) => {
  const { first, second } = await typeOnFirst(page);
  await activateSecondElsewhere(page);

  await page.getByRole("button", { name: "Check again" }).click();
  // Still sealed, still the same server: the typed text stays.
  await expect(page.locator("#unseal-share")).toHaveValue(TYPED, { timeout: LOAD_TIMEOUT });
  await page.getByRole("button", { name: "Unseal", exact: true }).click();

  await expect.poll(() => first.unseals.length + second.unseals.length, { timeout: LOAD_TIMEOUT }).toBe(1);
  expect(second.unseals).toEqual([]);
  // The passphrase travels as base64.
  expect(JSON.parse(first.unseals[0] ?? "")).toEqual({ secret: Buffer.from(TYPED).toString("base64") });
  await expectFirstOpen(page);
});

test("a first server removed in another page gives way to the active one, with an empty field", async ({ page }) => {
  const { first, second } = await typeOnFirst(page);
  await inOtherPage(page, () => {
    const saved = JSON.parse(localStorage.getItem("qrdb:profiles:v1") ?? "[]") as { id: string }[];
    localStorage.setItem("qrdb:profiles:v1", JSON.stringify(saved.filter((p) => p.id !== "first")));
    localStorage.setItem("qrdb:active-profile:v1", "second");
  });
  const asked = page.waitForRequest(`${SECOND}/v1/barrier/status`);

  first.sealed = false;
  await page.clock.runFor(POLL_MS);
  await asked;

  // The second server is sealed too: its own unseal screen, nothing typed.
  await expect(page.locator("#unseal-share")).toHaveValue("", { timeout: LOAD_TIMEOUT });
  await expect(page.getByRole("button", { name: "Unseal", exact: true })).toBeDisabled();
  expect(first.unseals).toEqual([]);
  expect(second.unseals).toEqual([]);
});
