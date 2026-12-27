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
 * Leases: Keep alive in a lease's open sheet shows the renewed remaining time
 * there, and its answer never lands in another lease's sheet.
 */
import type { Page, Route } from "@playwright/test";
import { webTest, expect, defaultWebMockState } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;
const GRANTED = 100;

interface Lease {
  id: number;
  ttl: number;
  granted_ttl: number;
  remaining_ttl: number;
}

function lease(id: number, ttl: number): Lease {
  return { id, ttl, granted_ttl: GRANTED, remaining_ttl: ttl };
}

function answer(route: Route, body: unknown): Promise<void> {
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

/** Opens the Leases tab on lease 1 at 25% and lease 2 at 50%. */
async function openLeases(page: Page): Promise<Map<number, Lease>> {
  const leases = new Map([lease(1, 25), lease(2, 50)].map((l) => [l.id, l]));
  // The database workspace opens on the KV explorer before the Leases tab.
  await page.route("**/kv/scan**", (route) => answer(route, { kvs: [], more: false }));
  await page.route("**/kv/revision**", (route) => answer(route, { revision: 1 }));
  await page.route("**/lease/list", (route) => answer(route, { leases: [...leases.values()] }));
  await page.route("**/lease/ttl?**", (route) => {
    const id = Number(new URL(route.request().url()).searchParams.get("lease_id"));
    return answer(route, leases.get(id));
  });
  await page.goto("/");
  await page.locator("aside").getByText("default").click();
  await expect(page.locator(".breadcrumbs").getByText("default", { exact: false })).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
  await page.getByRole("tab", { name: "Leases", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Leases", exact: true })).toBeVisible();
  return leases;
}

webTest.describe("Lease keep-alive in the open sheet", () => {
  webTest.use({
    webMockState: { ...defaultWebMockState, databases: [{ name: "default", backend: "pebble", status: "open" }] },
  });

  webTest("shows the renewed remaining time", async ({ page }) => {
    const leases = await openLeases(page);
    await page.route("**/lease/keepalive", (route) => {
      const renewed = lease(1, GRANTED);
      leases.set(1, renewed);
      return answer(route, renewed);
    });

    await page.getByRole("cell", { name: "1", exact: true }).click();
    const remaining = page.getByTestId("lease-remaining-pct");
    await expect(remaining).toHaveText("25%", { timeout: LOAD_TIMEOUT });

    await page.getByRole("button", { name: "Keep alive", exact: true }).click();

    await expect(remaining).toHaveText("100%");
    await expect(page.getByText("100s remaining of 100s", { exact: true })).toBeVisible();
  });

  webTest("a late answer does not replace another lease's sheet", async ({ page }) => {
    await openLeases(page);
    let held: Route | undefined;
    await page.route("**/lease/keepalive", (route) => {
      held = route;
    });

    await page.getByRole("cell", { name: "1", exact: true }).click();
    const remaining = page.getByTestId("lease-remaining-pct");
    await expect(remaining).toHaveText("25%", { timeout: LOAD_TIMEOUT });
    await page.getByRole("button", { name: "Keep alive", exact: true }).click();
    await expect.poll(() => held !== undefined).toBe(true);

    await page.keyboard.press("Escape");
    await expect(remaining).toHaveCount(0);
    await page.getByRole("cell", { name: "2", exact: true }).click();
    await expect(remaining).toHaveText("50%");

    if (held === undefined) throw new Error("no keep-alive is held");
    await answer(held, lease(1, GRANTED));
    await expect(page.getByText("Lease 1 keep-alive sent.")).toBeVisible();
    await expect(remaining).toHaveText("50%");
  });
});
