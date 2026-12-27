/*
 * Copyright (c) 2026 Jeremy Hahn
 * Copyright (c) 2026 Automate The Things, LLC
 *
 * This file is part of qrdb-console.
 *
 * qrdb-console is dual-licensed:
 *
 * 1. GNU Affero General Public License v3.0 (AGPL-3.0)
 *    See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html
 *
 * 2. Commercial License
 *    Contact licensing@automatethethings.com for commercial licensing options.
 */

// The Settings tab's compaction section against a server whose database list
// carries neither the compaction policy nor compactionUnavailable: only
// database.get and the update calls do. The section must show the policy the
// server holds, and must not save over one it has not read.

import {
  test,
  expect,
  secondLaunchEmbeddedState,
  injectError,
  clearError,
  type MockState,
} from "./fixtures/wails-mock.ts";
import type { Locator, Page } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;

const DB_NAME = "policydb";
const OTHER_DB = "otherdb";
const POLICY = { mode: "revision", retainRevisions: 5 };

const state: MockState = {
  ...secondLaunchEmbeddedState,
  databases: [
    { name: DB_NAME, backend: "pebble", status: "open", compaction: POLICY },
    {
      name: OTHER_DB,
      backend: "pebble",
      status: "open",
      compaction: { mode: "period", retainPeriod: "24h" },
    },
  ],
};

/** The switches the wrapped bindings read on every call. */
interface Control {
  /** Get answers compactionUnavailable, with no policy. */
  unavailable: boolean;
  /** Databases whose Get waits until its name is taken out of this list. */
  held: string[];
}

/**
 * Wraps the mocked DatabaseBinding so List drops the two compaction fields,
 * as the server's list does, and Get follows the page's Control.
 */
async function wrapDatabaseBinding(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Db = Record<string, unknown>;
    const w = window as unknown as {
      __compactionControl: Control;
      go: {
        main: {
          DatabaseBinding: {
            List: () => Promise<Db[]>;
            Get: (name: string) => Promise<Db>;
          };
        };
      };
    };
    w.__compactionControl = { unavailable: false, held: [] };
    const binding = w.go.main.DatabaseBinding;
    const without = (db: Db): Db => {
      const copy = { ...db };
      delete copy.compaction;
      delete copy.compactionUnavailable;
      return copy;
    };
    const list = binding.List;
    binding.List = async () => (await list()).map(without);
    const get = binding.Get;
    binding.Get = async (name: string) => {
      while (w.__compactionControl.held.includes(name)) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      const db = await get(name);
      return w.__compactionControl.unavailable
        ? { ...without(db), compactionUnavailable: true }
        : db;
    };
  });
}

async function control(page: Page, change: Partial<Control>): Promise<void> {
  await page.evaluate((c: Partial<Control>) => {
    Object.assign(
      (window as unknown as { __compactionControl: Control }).__compactionControl,
      c,
    );
  }, change);
}

/** Opens the named database's Settings tab; returns the compaction section. */
async function openSettings(page: Page, name: string): Promise<Locator> {
  await page.locator("aside").getByText(name, { exact: true }).click();
  await expect(
    page.locator(".breadcrumbs").getByText(name, { exact: false }),
  ).toBeVisible({ timeout: LOAD_TIMEOUT });
  const main = page.locator("main");
  await main.getByRole("tab", { name: "Settings" }).click();
  const section = main.getByTestId("db-settings-compaction");
  await expect(section).toBeVisible({ timeout: LOAD_TIMEOUT });
  return section;
}

function saveButton(section: Locator): Locator {
  return section.getByRole("button", { name: "Save compaction policy" });
}

async function expectStoredPolicyShown(section: Locator): Promise<void> {
  const mode = section.getByRole("combobox");
  await expect(mode).toHaveValue("revision");
  await expect(mode.locator("option:checked")).toHaveText("Keep last N revisions");
  await expect(section.getByLabel("Revisions to keep")).toHaveValue("5");
}

/** The compaction policy the mock server holds for the test database. */
async function storedPolicy(page: Page): Promise<unknown> {
  return page.evaluate((name: string) => {
    const s = (window as unknown as Record<string, unknown>)
      .__QRDB_MOCK_STATE__ as { databases: { name: string; compaction?: unknown }[] };
    return s.databases.find((d) => d.name === name)?.compaction;
  }, DB_NAME);
}

test.describe("Database settings - the compaction policy the server holds", () => {
  test.use({ mockState: state });

  test.beforeEach(async ({ page }) => {
    await wrapDatabaseBinding(page);
    await page.goto("/");
    await expect(
      page.locator("aside").getByText(DB_NAME, { exact: true }),
    ).toBeVisible({ timeout: LOAD_TIMEOUT });
  });

  test("shows the stored policy the list does not carry", async ({ page }) => {
    const section = await openSettings(page, DB_NAME);
    await expectStoredPolicyShown(section);
    await expect(saveButton(section)).toBeEnabled();
  });

  test("Save is disabled while the policy is being read", async ({ page }) => {
    await control(page, { held: [DB_NAME] });
    const section = await openSettings(page, DB_NAME);
    await expect(saveButton(section)).toBeDisabled();

    await control(page, { held: [] });
    await expectStoredPolicyShown(section);
    await expect(saveButton(section)).toBeEnabled();
  });

  test("Save is disabled when the read fails, until a Reload reads the policy", async ({ page }) => {
    await injectError(page, "DatabaseBinding.Get", "database read refused");
    const section = await openSettings(page, DB_NAME);
    await expect(section.getByText("The current policy could not be read")).toBeVisible();
    await expect(section.getByText("database read refused")).toBeVisible();
    await expect(saveButton(section)).toBeDisabled();

    await clearError(page, "DatabaseBinding.Get");
    await section.getByRole("button", { name: "Reload" }).click();
    await expectStoredPolicyShown(section);
    await expect(saveButton(section)).toBeEnabled();
  });

  test("compactionUnavailable blocks Save; Reload then shows the policy and Save works", async ({ page }) => {
    await control(page, { unavailable: true });
    const section = await openSettings(page, DB_NAME);
    await expect(section.getByText("The current policy could not be read")).toBeVisible();
    await expect(saveButton(section)).toBeDisabled();
    expect(await storedPolicy(page)).toEqual(POLICY);

    await control(page, { unavailable: false });
    await section.getByRole("button", { name: "Reload" }).click();
    await expectStoredPolicyShown(section);
    await expect(section.getByText("The current policy could not be read")).toHaveCount(0);

    await section.getByLabel("Revisions to keep").fill("7");
    await saveButton(section).click();
    await expect(section.getByTestId("outcome-success")).toHaveText("Compaction policy saved.");
    expect(await storedPolicy(page)).toEqual({ mode: "revision", retainRevisions: 7 });
  });

  test("an answer for a database that is no longer open is dropped", async ({ page }) => {
    await control(page, { held: [DB_NAME] });
    await openSettings(page, DB_NAME);
    const section = await openSettings(page, OTHER_DB);
    await expect(section.getByLabel("Retention period")).toHaveValue("24h");

    // Release the first database's read, and wait until it has been answered.
    await control(page, { held: [] });
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
    await expect(section.getByRole("combobox")).toHaveValue("period");
    await expect(section.getByLabel("Retention period")).toHaveValue("24h");
    await expect(saveButton(section)).toBeEnabled();
  });
});
