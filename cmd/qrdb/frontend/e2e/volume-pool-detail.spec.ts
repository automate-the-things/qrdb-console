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
 * Leaving a volume pool's page while a save or its reload is still running,
 * and sorting the catalog by its byte columns.
 */

import { test, expect, secondLaunchEmbeddedState } from "./fixtures/wails-mock.ts";
import type { Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;

type Binding = Record<string, (...args: unknown[]) => Promise<unknown>>;
type MockWindow = {
  go: { main: { VolumePoolBinding: Binding } };
  heldCalls?: Record<string, number>;
  releaseHeld?: Record<string, () => void>;
};

async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function seedPools(page: Page, names: string[]): Promise<void> {
  await page.evaluate(async (all) => {
    const w = window as unknown as MockWindow;
    for (const name of all) await w.go.main.VolumePoolBinding.Create({ name });
  }, names);
}

async function gotoVolumePools(page: Page): Promise<void> {
  await page.locator("aside").getByText("Volume Pools").click();
  await expect(page.locator(".breadcrumbs").getByText("Volume Pools")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function openPool(page: Page, name: string): Promise<void> {
  await page.locator("main").getByRole("cell", { name, exact: true }).click();
  await expect(page.getByTestId("volume-pool-detail-name")).toHaveText(name, { timeout: LOAD_TIMEOUT });
}

/** Holds every later call of a volume pool method until `release`. */
async function hold(page: Page, method: string): Promise<void> {
  await page.evaluate((m) => {
    const w = window as unknown as MockWindow;
    const calls = (w.heldCalls ??= {});
    const releases = (w.releaseHeld ??= {});
    calls[m] = 0;
    const gate = new Promise<void>((resolve) => (releases[m] = resolve));
    const binding = w.go.main.VolumePoolBinding;
    const original = binding[m];
    binding[m] = async (...args) => {
      calls[m]++;
      await gate;
      return original(...args);
    };
  }, method);
}

async function waitHeld(page: Page, method: string): Promise<void> {
  await expect
    .poll(() => page.evaluate((m) => (window as unknown as MockWindow).heldCalls?.[m] ?? 0, method))
    .toBeGreaterThan(0);
}

async function release(page: Page, method: string): Promise<void> {
  await page.evaluate((m) => (window as unknown as MockWindow).releaseHeld?.[m](), method);
}

test.describe("Volume pool page", () => {
  test.use({ mockState: secondLaunchEmbeddedState });

  test("Back during the reload after a save shows the pools", async ({ page }) => {
    await openApp(page);
    await seedPools(page, ["bulk", "fast"]);
    await gotoVolumePools(page);
    await openPool(page, "fast");

    await hold(page, "Get");
    await page.locator("#volume-pool-edit-description").fill("nvme");
    await page.getByTestId("volume-pool-save").click();
    await waitHeld(page, "Get");
    await page.getByTestId("volume-pool-back").click();
    await release(page, "Get");

    const main = page.locator("main");
    await expect(main.getByRole("cell", { name: "bulk", exact: true })).toBeVisible();
    await expect(main.getByRole("cell", { name: "fast", exact: true })).toBeVisible();
    await openPool(page, "bulk");
  });

  test("Back during a save reports the saved pool and reopens nothing", async ({ page }) => {
    await openApp(page);
    await seedPools(page, ["bulk", "fast"]);
    await gotoVolumePools(page);
    await openPool(page, "fast");

    await hold(page, "Update");
    await page.locator("#volume-pool-edit-capacity").fill("2048");
    await page.getByTestId("volume-pool-save").click();
    await waitHeld(page, "Update");
    await page.getByTestId("volume-pool-back").click();
    const main = page.locator("main");
    await expect(main.getByRole("cell", { name: "fast", exact: true })).toBeVisible();
    await release(page, "Update");

    await expect(page.getByText('Volume pool "fast" updated')).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("volume-pool-detail")).toHaveCount(0);
    // The list was read before the save took effect: it is read again.
    await expect(main.locator("tr").filter({ hasText: "fast" })).toContainText("2.0 KiB");
  });

  test("a save that ends with another pool open leaves that pool's page alone", async ({ page }) => {
    await openApp(page);
    await seedPools(page, ["bulk", "fast"]);
    await gotoVolumePools(page);
    await openPool(page, "fast");

    await hold(page, "Update");
    await page.locator("#volume-pool-edit-description").fill("nvme");
    await page.getByTestId("volume-pool-save").click();
    await waitHeld(page, "Update");
    await page.getByTestId("volume-pool-back").click();
    await openPool(page, "bulk");
    await page.locator("#volume-pool-edit-description").fill("unsaved text");
    await release(page, "Update");

    await expect(page.getByText('Volume pool "fast" updated')).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByText('Volume pool "bulk" updated')).toHaveCount(0);
    await expect(page.getByTestId("volume-pool-save")).toBeEnabled();
    await expect(page.getByTestId("volume-pool-detail-name")).toHaveText("bulk");
    await expect(page.locator("#volume-pool-edit-description")).toHaveValue("unsaved text");
  });

  test("Capacity, Reserved and Used sort by size, not by their text", async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => {
      const w = window as unknown as MockWindow;
      const pool = (name: string, bytes: number): Record<string, unknown> => ({
        name,
        provider: "dir",
        capacityBytes: bytes,
        reservedBytes: bytes,
        usedBytes: bytes,
        tenantCount: 0,
        overcommit: 1,
        nodes: { ready: 1, locked: 0, unavailable: 0, unmapped: 0 },
      });
      const pools = [pool("mega", 1024 * 1024), pool("kilo", 900 * 1024), pool("zero", 0)];
      w.go.main.VolumePoolBinding.List = () => Promise.resolve(pools);
    });
    await gotoVolumePools(page);

    const main = page.locator("main");
    const names = main.locator("tbody tr").getByText(/^(mega|kilo|zero)$/);
    await expect(names).toHaveText(["mega", "kilo", "zero"]);
    for (const column of ["Capacity", "Reserved", "Used"]) {
      const header = main.getByRole("columnheader", { name: column });
      await header.click();
      await expect(header).toHaveAttribute("aria-sort", "ascending");
      await expect(names).toHaveText(["zero", "kilo", "mega"]);
    }
    const row = (name: string) => main.locator("tr").filter({ hasText: name });
    await expect(row("kilo")).toContainText("900.0 KiB");
    await expect(row("mega")).toContainText("1.0 MiB");
    await expect(row("zero")).toContainText("derived");
    await expect(row("zero")).toContainText("0 B");
  });

  for (const [column, key] of [
    ["Capacity", "capacityBytes"],
    ["Reserved", "reservedBytes"],
    ["Used", "usedBytes"],
  ]) {
    test(`${column} filters by bytes across a unit border`, async ({ page }) => {
      const MIB = 1024 * 1024;
      await openApp(page);
      await page.evaluate(
        ({ k, mib }) => {
          const w = window as unknown as MockWindow;
          const pool = (name: string, bytes: number): Record<string, unknown> => ({
            name,
            provider: "dir",
            capacityBytes: 1,
            reservedBytes: 1,
            usedBytes: 1,
            tenantCount: 0,
            overcommit: 1,
            nodes: { ready: 1, locked: 0, unavailable: 0, unmapped: 0 },
            [k]: bytes,
          });
          const pools = [pool("below", 900 * mib), pool("above", 1024 * mib)];
          w.go.main.VolumePoolBinding.List = () => Promise.resolve(pools);
        },
        { k: key, mib: MIB },
      );
      await gotoVolumePools(page);

      const main = page.locator("main");
      const names = main.locator("tbody tr").getByText(/^(below|above)$/);
      await expect(names).toHaveText(["below", "above"]);
      const filter = async (min: number, max: number): Promise<void> => {
        await main.getByRole("columnheader", { name: column }).getByTitle("Filter this column").click();
        await main.getByPlaceholder("Min").fill(String(min));
        await main.getByPlaceholder("Max").fill(String(max));
        await main.getByPlaceholder("Max").press("Enter");
      };
      await filter(1000 * MIB, 2048 * MIB);
      await expect(names).toHaveText(["above"]);
      await filter(900 * MIB, 1000 * MIB);
      await expect(names).toHaveText(["below"]);
    });
  }

  for (const fails of [false, true]) {
    test(`an older list read that ${fails ? "fails" : "answers"} last does not replace the newer one`, async ({ page }) => {
      await openApp(page);
      await seedPools(page, ["bulk", "fast"]);
      await gotoVolumePools(page);
      await openPool(page, "fast");

      await hold(page, "Update");
      await page.locator("#volume-pool-edit-capacity").fill("2048");
      await page.getByTestId("volume-pool-save").click();
      await waitHeld(page, "Update");

      // The next list read takes its rows now, before the save, and answers
      // only when released. The one after it is not held.
      await page.evaluate((fail) => {
        const w = window as unknown as MockWindow;
        const binding = w.go.main.VolumePoolBinding;
        const original = binding.List;
        const calls = (w.heldCalls ??= {});
        calls.List = 0;
        const gate = new Promise<void>((resolve) => ((w.releaseHeld ??= {}).List = resolve));
        binding.List = async (...args) => {
          const first = calls.List++ === 0;
          const rows = JSON.parse(JSON.stringify(await original(...args))) as unknown;
          if (!first) return rows;
          await gate;
          if (fail) throw new Error("old read refused");
          return rows;
        };
      }, fails);
      await page.getByTestId("volume-pool-back").click();
      await waitHeld(page, "List");
      await release(page, "Update");

      const main = page.locator("main");
      const fast = main.locator("tr").filter({ hasText: "fast" });
      await expect(fast).toContainText("2.0 KiB", { timeout: LOAD_TIMEOUT });

      await release(page, "List");
      // Two frames: the released answer has been handled and drawn.
      await page.evaluate(
        () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
      );
      await expect(fast).toContainText("2.0 KiB");
      await expect(page.getByTestId("volume-pool-list-error")).toHaveCount(0);
      await expect(page.getByText("old read refused")).toHaveCount(0);
    });
  }
});
