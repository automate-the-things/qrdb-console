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
 * Web mode: what Add Server does with the state the new server answers. A
 * sealed server becomes the active one and opens its Seal Manager, as a
 * click on it in the rail does; a connected one opens its dashboard.
 */

import { webTest as test, expect } from "./fixtures/web-mode-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;
const SECOND = "https://second-server.test:9443";
const ACTIVE_KEY = "qrdb:active-profile:v1";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
};

/**
 * Answers every call to SECOND as a reachable server in the given barrier
 * state. `then` is what it becomes after its first status answer, which the
 * connect reads; the activation reads the next one.
 */
async function mockSecond(
  page: Page,
  sealed: boolean,
  initialized = true,
  then?: "sealed" | "unreachable" | "uninitialized" | "unsealed",
): Promise<void> {
  let changed = false;
  await page.route(`${SECOND}/**`, async (route) => {
    if (changed && then === "unreachable") {
      await route.abort();
      return;
    }
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    const path = new URL(route.request().url()).pathname;
    let body: unknown = {};
    if (path.endsWith("/barrier/status")) {
      const uninitialized = changed && then === "uninitialized";
      body = {
        sealed: changed && then === "unsealed" ? false : sealed || uninitialized || (changed && then === "sealed"),
        initialized: initialized && !uninitialized,
      };
      changed = then !== undefined;
    }
    if (path.includes("database")) body = { databases: [] };
    if (path.includes("credentials")) body = { names: [] };
    if (path.includes("health")) body = { status: "ok" };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: CORS,
      body: JSON.stringify(body),
    });
  });
}

/**
 * Counts the activations the page makes: each one saves the active server's
 * ID. Call it before the page loads; the result reads the count so far.
 */
async function countActivations(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript((key) => {
    const w = window as unknown as { activations: number };
    w.activations = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string): void {
      if (k === key && v !== "self") w.activations += 1;
      setItem.call(this, k, v);
    };
  }, ACTIVE_KEY);
  return () => page.evaluate(() => (window as unknown as { activations: number }).activations);
}

/** Loads the shell and adds SECOND through the Add Server form. */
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

test("adding a sealed server activates it and opens its Seal Manager", async ({ page }) => {
  const activations = await countActivations(page);
  await mockSecond(page, true);
  await addSecond(page);

  await expect(page.locator(".modal-box")).toHaveCount(0, { timeout: LOAD_TIMEOUT });
  const crumbs = page.locator(".breadcrumbs");
  await expect(crumbs.getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(crumbs.getByText("Seal Manager")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(page.getByText("Server is sealed. Use Seal Manager to unseal.")).toBeVisible();
  await expect(page.getByTestId("workspace-not-connected")).toHaveCount(0);
  expect(await activations()).toBe(1);
  // The activation is saved, so a reload returns to the same server.
  expect(await page.evaluate((k) => localStorage.getItem(k), ACTIVE_KEY)).not.toBe("self");
});

test("adding a server that was never initialized names the init command, not an unseal", async ({ page }) => {
  // A fresh server answers sealed and not initialized: there is nothing to unseal.
  await mockSecond(page, true, false);
  await addSecond(page);

  await expect(page.getByText("Server needs initialization. Use the CLI: qrdb init")).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
  await expect(page.locator(".modal-box")).toHaveCount(0);
  await expect(page.getByText("Server is sealed. Use Seal Manager to unseal.")).toHaveCount(0);
  await expect(page.locator(".breadcrumbs").getByText("Seal Manager")).toHaveCount(0);
});

test("a server that seals between the connect and its activation opens its Seal Manager", async ({ page }) => {
  const activations = await countActivations(page);
  await mockSecond(page, false, true, "sealed");
  await addSecond(page);

  await expect(page.locator(".modal-box")).toHaveCount(0, { timeout: LOAD_TIMEOUT });
  await expect(page.getByText("Server is sealed. Use Seal Manager to unseal.")).toBeVisible({ timeout: LOAD_TIMEOUT });
  const crumbs = page.locator(".breadcrumbs");
  await expect(crumbs.getByText("Second")).toBeVisible();
  await expect(crumbs.getByText("Seal Manager")).toBeVisible();
  expect(await activations()).toBe(1);
});

test("a server lost between the connect and its activation keeps the form open with the error", async ({ page }) => {
  await mockSecond(page, false, true, "unreachable");
  await addSecond(page);

  const form = page.locator(".modal-box").getByTestId("add-server-form");
  await expect(form.getByRole("alert")).toHaveText("Unreachable", { timeout: LOAD_TIMEOUT });
  await expect(form.locator("#ext-address")).toHaveValue(SECOND);
});

test("a sealed server lost before its activation keeps the form open with the error", async ({ page }) => {
  await mockSecond(page, true, true, "unreachable");
  await addSecond(page);

  const form = page.locator(".modal-box").getByTestId("add-server-form");
  await expect(form.getByRole("alert")).toHaveText("Unreachable", { timeout: LOAD_TIMEOUT });
  await expect(form.locator("#ext-address")).toHaveValue(SECOND);
  await expect(page.getByText("Server is sealed. Use Seal Manager to unseal.")).toHaveCount(0);
});

test("connecting a saved sealed server that is lost before its activation reports the error", async ({ page }) => {
  await mockSecond(page, true, true, "unreachable");
  await page.addInitScript((address) => {
    const profile = { id: "second", name: "Second", type: "external", external: { transport: "rest", address } };
    localStorage.setItem("qrdb:profiles:v1", JSON.stringify([profile]));
  }, SECOND);
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.locator("aside").getByTitle("Add server").first().click();
  const card = page.locator(".modal-box").getByTestId("connection-profile").filter({ hasText: SECOND });
  await card.getByRole("button", { name: "Connect", exact: true }).click();

  await expect(page.locator(".toast").getByText("Unreachable")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(page.getByText("Server is sealed. Use Seal Manager to unseal.")).toHaveCount(0);
});

for (const first of ["connected", "sealed"]) {
  test(`a ${first} server found uninitialized by its activation is not made active`, async ({ page }) => {
    const activations = await countActivations(page);
    await mockSecond(page, first === "sealed", true, "uninitialized");
    await addSecond(page);

    await expect(page.getByText("Server needs initialization. Use the CLI: qrdb init")).toBeVisible({
      timeout: LOAD_TIMEOUT,
    });
    await expect(page.locator(".modal-box")).toHaveCount(0);
    // The page's own server stays the active one, here and after a reload.
    await expect(page.getByTestId("scope-server")).toContainText("This Server");
    expect(await activations()).toBe(0);
    expect(await page.evaluate((k) => localStorage.getItem(k), ACTIVE_KEY)).toBe("self");
    await page.reload();
    await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("scope-server")).toContainText("This Server");
  });
}

for (const [first, view] of [
  ["connected", "Home"],
  ["sealed", "Seal Manager"],
] as const) {
  test(`a ${first} server whose status fails after its activation still opens its ${view}`, async ({ page }) => {
    await mockSecond(page, first === "sealed");
    // The activation saves the server once its own read succeeded: every
    // status read after that fails.
    await page.route(`${SECOND}/**/barrier/status`, async (route) => {
      const active = await page.evaluate((k) => localStorage.getItem(k), ACTIVE_KEY);
      await (active === "self" ? route.fallback() : route.abort());
    });
    await addSecond(page);

    await expect(page.locator(".modal-box")).toHaveCount(0, { timeout: LOAD_TIMEOUT });
    const crumbs = page.locator(".breadcrumbs");
    await expect(crumbs.getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(crumbs.getByText(view)).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("workspace-not-connected")).toHaveCount(0);
    await expect(page.locator(".toast").getByText("Unreachable")).toHaveCount(0);
  });
}

test("a server unsealed between the connect and its activation gets its topology read", async ({ page }) => {
  await mockSecond(page, true, true, "unsealed");
  const topology = page.waitForRequest((r) => r.url().startsWith(SECOND) && r.url().includes("topology"), {
    timeout: LOAD_TIMEOUT,
  });
  await addSecond(page);
  await topology;
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
});

for (const first of ["connected", "sealed"]) {
  test(`a ${first} server deleted while its first status read is pending is reported, not opened`, async ({ page }) => {
    const activations = await countActivations(page);
    await mockSecond(page, first === "sealed");
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    let pending = false;
    await page.route(`${SECOND}/**/barrier/status`, async (route) => {
      if (route.request().method() === "GET") {
        pending = true;
        await released;
      }
      await route.fallback();
    });
    await addSecond(page);
    await expect.poll(() => pending, { timeout: LOAD_TIMEOUT }).toBe(true);

    const card = page.locator(".modal-box").getByTestId("connection-profile").filter({ hasText: SECOND });
    await card.getByRole("button", { name: "Delete profile" }).click();
    await page.getByTestId("delete-connection-dialog-confirm").click();
    await expect(card).toHaveCount(0);
    release();

    const form = page.locator(".modal-box").getByTestId("add-server-form");
    await expect(form.getByRole("alert")).toHaveText("Profile not found", { timeout: LOAD_TIMEOUT });
    // The page's own server stays the active one. It is the only one left, so
    // the breadcrumb names it as plain text: scope-server is the menu of two or more.
    await expect(page.getByTestId("scope-switcher").getByText("This Server", { exact: true })).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), ACTIVE_KEY)).toBe("self");
    await expect(page.getByText("Server is sealed. Use Seal Manager to unseal.")).toHaveCount(0);
    expect(await activations()).toBe(0);
  });
}

test("adding a connected server opens its dashboard", async ({ page }) => {
  await mockSecond(page, false);
  await addSecond(page);

  await expect(page.locator(".modal-box")).toHaveCount(0, { timeout: LOAD_TIMEOUT });
  const crumbs = page.locator(".breadcrumbs");
  await expect(crumbs.getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(crumbs.getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(page.getByTestId("workspace-not-connected")).toHaveCount(0);
});
