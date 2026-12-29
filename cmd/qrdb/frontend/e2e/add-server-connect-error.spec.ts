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
 * Add Server with a server that does not answer: the form stays open with
 * the error, and a retry reuses the profile the first attempt saved.
 */

import { webTest as test, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 10_000;
const SECOND = "https://second-server.test:9443";
const PROFILES_KEY = "qrdb:profiles:v1";

test("a failed connect keeps the form open and a retry saves no second profile", async ({ page }) => {
  let attempts = 0;
  await page.route(`${SECOND}/**`, async (route) => {
    attempts += 1;
    await route.abort();
  });

  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await page.locator("aside").getByTitle("Add server").first().click();
  const modal = page.locator(".modal-box");
  await modal.getByRole("button", { name: "Server", exact: true }).click();
  const form = modal.getByTestId("add-server-form");
  await modal.locator("#ext-name").fill("Second");
  await modal.locator("#ext-transport").selectOption("rest");
  await modal.locator("#ext-address").fill(SECOND);
  const connect = form.getByRole("button", { name: "Connect", exact: true });
  await connect.click();

  // Scoped to the form: the server's card shows the same text.
  await expect(form.getByRole("alert")).toHaveText("Unreachable", { timeout: LOAD_TIMEOUT });
  // What was typed is still there to correct.
  await expect(modal.locator("#ext-address")).toHaveValue(SECOND);

  const before = attempts;
  await connect.click();
  await expect.poll(() => attempts, { timeout: LOAD_TIMEOUT }).toBeGreaterThan(before);
  await expect(form.getByRole("alert")).toHaveText("Unreachable", { timeout: LOAD_TIMEOUT });

  const names = await page.evaluate(
    (k) => (JSON.parse(localStorage.getItem(k) ?? "[]") as Array<{ name: string }>).map((p) => p.name),
    PROFILES_KEY,
  );
  expect(names.filter((n) => n === "Second")).toHaveLength(1);
});
