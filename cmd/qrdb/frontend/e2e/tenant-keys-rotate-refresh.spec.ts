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
 * Tenant keys (#/keys/tenant): a Refresh started before a rotation or a
 * retirement holds an older state than that action's own answer. When it
 * arrives last, neither its answer nor its failure may replace the newer
 * keyring.
 */
import type { Page, Route } from "@playwright/test";
import { webTest, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;

interface Keyring {
  tenant_id: string;
  algorithm: string;
  current_version: number;
  versions: { version: number; created_at: string; retired_at?: string }[];
}

function keyring(currentVersion: number): Keyring {
  return {
    tenant_id: "t1",
    algorithm: "AES-256-GCM",
    current_version: currentVersion,
    versions: Array.from({ length: currentVersion }, (_, i) => ({
      version: i + 1,
      created_at: `2026-12-0${i + 1}T00:00:00Z`,
    })),
  };
}

function answer(route: Route, body: Keyring): Promise<void> {
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

function refuse(route: Route): Promise<void> {
  return route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"tenant sealed"}' });
}

/**
 * Opens the page at version 2, then starts a Refresh and leaves it unanswered.
 * The returned function answers it and waits until the page has taken it in.
 */
async function openWithHeldRefresh(page: Page): Promise<(respond: (route: Route) => Promise<void>) => Promise<void>> {
  let hold = false;
  let held: Route | undefined;
  await page.route("**/v1/dek/status**", async (route) => {
    if (hold) held = route;
    else await answer(route, keyring(2));
  });
  await page.goto("/");
  const nav = page.locator("aside").getByRole("button", { name: "Tenant keys", exact: true });
  await expect(nav).toBeVisible({ timeout: LOAD_TIMEOUT });
  await nav.click();
  await expect(page.getByTestId("tenant-keys-current")).toHaveText("2", { timeout: LOAD_TIMEOUT });

  hold = true;
  const refresh = page.getByTestId("tenant-keys-refresh");
  await refresh.click();
  await expect.poll(() => held !== undefined).toBe(true);
  await expect(refresh).toHaveAttribute("aria-busy", "true");

  return async (respond) => {
    if (held === undefined) throw new Error("no refresh is held");
    await respond(held);
    await expect(refresh).not.toHaveAttribute("aria-busy", "true", { timeout: LOAD_TIMEOUT });
  };
}

webTest("a refresh started before a rotation does not bring back the old current version", async ({ page }) => {
  await page.route("**/v1/dek/rotate**", (route) => answer(route, keyring(3)));
  const release = await openWithHeldRefresh(page);

  await page.getByTestId("tenant-keys-rotate").click();
  await expect(page.getByTestId("tenant-keys-current")).toHaveText("3", { timeout: LOAD_TIMEOUT });

  await release((route) => answer(route, keyring(2)));

  await expect(page.getByTestId("tenant-keys-current")).toHaveText("3");
  await expect(page.getByTestId("tenant-keys-version-3")).toBeVisible();
});

webTest("a refresh that fails after a rotation does not clear the rotated keyring", async ({ page }) => {
  await page.route("**/v1/dek/rotate**", (route) => answer(route, keyring(3)));
  const release = await openWithHeldRefresh(page);

  await page.getByTestId("tenant-keys-rotate").click();
  await expect(page.getByTestId("tenant-keys-current")).toHaveText("3", { timeout: LOAD_TIMEOUT });

  await release(refuse);

  await expect(page.getByTestId("tenant-keys-current")).toHaveText("3");
  await expect(page.getByTestId("tenant-keys-error")).toHaveCount(0);
});

webTest("a rotation that succeeds after a failed refresh shows the rotated keyring", async ({ page }) => {
  let rotation: Route | undefined;
  await page.route("**/v1/dek/rotate**", (route) => {
    rotation = route;
  });
  const release = await openWithHeldRefresh(page);

  await page.getByTestId("tenant-keys-rotate").click();
  await expect.poll(() => rotation !== undefined).toBe(true);
  await release(refuse);
  await expect(page.getByTestId("tenant-keys-error")).toBeVisible();

  if (rotation === undefined) throw new Error("no rotation is held");
  await answer(rotation, keyring(3));

  await expect(page.getByTestId("tenant-keys-current")).toHaveText("3", { timeout: LOAD_TIMEOUT });
  await expect(page.getByTestId("tenant-keys-error")).toHaveCount(0);
});

webTest("a refresh started before a retirement does not bring the retired key back", async ({ page }) => {
  const retired = keyring(2);
  retired.versions[0].retired_at = "2026-12-03T00:00:00Z";
  await page.route("**/v1/dek/retire**", (route) => answer(route, retired));
  const release = await openWithHeldRefresh(page);

  await page.getByTestId("tenant-keys-retire-1").click();
  await page.getByTestId("tenant-keys-retire-confirm-confirm").click();
  await expect(page.getByTestId("tenant-keys-state-1")).toContainText("retired", { timeout: LOAD_TIMEOUT });

  await release((route) => answer(route, keyring(2)));

  await expect(page.getByTestId("tenant-keys-state-1")).toContainText("retired");
  await expect(page.getByTestId("tenant-keys-retire-1")).toHaveCount(0);
});
