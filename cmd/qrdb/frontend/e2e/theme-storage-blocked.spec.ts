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
 * Theme with blocked browser storage: a theme that cannot be read falls back
 * to the default and the app still starts, and a theme that cannot be saved
 * still applies to the page.
 */
import type { Page } from "@playwright/test";
import { webTest, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;

/** Makes one localStorage method throw for the theme's key, as blocked storage does. */
async function blockThemeStorage(page: Page, method: "getItem" | "setItem"): Promise<void> {
  await page.addInitScript((name) => {
    const original = Storage.prototype[name] as (...args: string[]) => string | null;
    Object.defineProperty(Storage.prototype, name, {
      configurable: true,
      value(this: Storage, ...args: string[]) {
        if (args[0] === "qrdb-theme") throw new DOMException("The operation is insecure.", "SecurityError");
        return original.apply(this, args);
      },
    });
  }, method);
}

function shellNav(page: Page) {
  return page.locator("aside").getByRole("button", { name: "Tenant keys", exact: true });
}

webTest("the app starts when the saved theme cannot be read", async ({ page }) => {
  await blockThemeStorage(page, "getItem");
  await page.goto("/");

  await expect(shellNav(page)).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

webTest("the app leaves its loading screen when the browser refuses localStorage itself", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Access is denied for this document.", "SecurityError");
      },
    });
  });
  await page.goto("/");

  // The loading screen has no button; every screen after it does.
  await expect(page.getByRole("button").first()).toBeVisible({ timeout: LOAD_TIMEOUT });
  await expect(page.getByText("Initializing QRDB...")).toHaveCount(0);
});

webTest("a theme that cannot be saved still applies to the page", async ({ page }) => {
  await blockThemeStorage(page, "setItem");
  await page.goto("/");
  await expect(shellNav(page)).toBeVisible({ timeout: LOAD_TIMEOUT });
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");

  const toggle = page.getByRole("button", { name: "Toggle theme", exact: true });
  await toggle.click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await toggle.click();
  await expect(html).toHaveAttribute("data-theme", "dark");
});
