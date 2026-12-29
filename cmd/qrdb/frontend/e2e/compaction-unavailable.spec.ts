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
import { webTest } from "./fixtures/web-mode-mock.ts";
import type { Locator, Page, Route } from "@playwright/test";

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
  /** Databases whose Get has answered, in order. */
  readsAnswered: string[];
  /** Databases whose UpdateCompaction waits in the same way. */
  heldSaves: string[];
  /** Databases whose UpdateCompaction has answered, in order. */
  savesAnswered: string[];
}

/**
 * Wraps the mocked DatabaseBinding so List drops the two compaction fields,
 * as the server's list does, and Get and UpdateCompaction follow the page's
 * Control.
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
            UpdateCompaction: (name: string, req: unknown) => Promise<Db>;
          };
        };
      };
    };
    w.__compactionControl = {
      unavailable: false,
      held: [],
      readsAnswered: [],
      heldSaves: [],
      savesAnswered: [],
    };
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
      w.__compactionControl.readsAnswered.push(name);
      return w.__compactionControl.unavailable
        ? { ...without(db), compactionUnavailable: true }
        : db;
    };
    const update = binding.UpdateCompaction;
    binding.UpdateCompaction = async (name: string, req: unknown) => {
      while (w.__compactionControl.heldSaves.includes(name)) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      try {
        return await update(name, req);
      } finally {
        w.__compactionControl.savesAnswered.push(name);
      }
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

async function answered(
  page: Page,
  which: "readsAnswered" | "savesAnswered",
): Promise<string[]> {
  return page.evaluate(
    (key: "readsAnswered" | "savesAnswered") =>
      (window as unknown as { __compactionControl: Control }).__compactionControl[key],
    which,
  );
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

/**
 * Moves from one database's Settings tab straight to another's by the hash, as
 * an edited address or the browser's history does. Unlike a click in the
 * sidebar, which opens the Data tab, this keeps the same form on the page.
 */
async function moveSettingsTo(page: Page, from: string, to: string): Promise<Locator> {
  await page.evaluate(([a, b]: [string, string]) => {
    window.location.hash = window.location.hash.replace(a, b);
  }, [from, to] as [string, string]);
  await expect(
    page.locator(".breadcrumbs").getByText(to, { exact: false }),
  ).toBeVisible({ timeout: LOAD_TIMEOUT });
  return page.locator("main").getByTestId("db-settings-compaction");
}

function saveButton(section: Locator): Locator {
  return section.getByRole("button", { name: "Save compaction policy" });
}

/**
 * While the policy is not known the fields cannot be edited. Mode is the only
 * one on the form then: it stands on "Off", which has no number to set.
 */
async function expectFieldsLocked(section: Locator): Promise<void> {
  await expect(section.getByRole("combobox")).toBeDisabled();
}

/** The stored policy is on the form, and can be edited. */
async function expectStoredPolicyShown(section: Locator): Promise<void> {
  const mode = section.getByRole("combobox");
  await expect(mode).toHaveValue("revision");
  await expect(mode.locator("option:checked")).toHaveText("Keep last N revisions");
  await expect(mode).toBeEnabled();
  await expect(section.getByLabel("Revisions to keep")).toHaveValue("5");
  await expect(section.getByLabel("Revisions to keep")).toBeEnabled();
}

/** The compaction policy the mock server holds for the test database. */
async function storedPolicy(page: Page): Promise<unknown> {
  return page.evaluate((name: string) => {
    const s = (window as unknown as Record<string, unknown>)
      .__QRDB_MOCK_STATE__ as { databases: { name: string; compaction?: unknown }[] };
    return s.databases.find((d) => d.name === name)?.compaction;
  }, DB_NAME);
}

/** Saves 7 revisions on the test database, and holds that save. */
async function startHeldSave(page: Page): Promise<Locator> {
  const section = await openSettings(page, DB_NAME);
  await expectStoredPolicyShown(section);
  await control(page, { heldSaves: [DB_NAME] });
  await section.getByLabel("Revisions to keep").fill("7");
  await saveButton(section).click();
  await expect(saveButton(section)).toBeDisabled();
  return section;
}

/** Lets the held save go through, or fail. */
async function endHeldSave(page: Page, fails: boolean): Promise<void> {
  if (fails) await injectError(page, "DatabaseBinding.UpdateCompaction", "policy refused");
  await control(page, { heldSaves: [] });
  await expect.poll(() => answered(page, "savesAnswered")).toContain(DB_NAME);
}

/** The reopened form says why it waits, and offers no Save. */
async function expectWaitsForSave(page: Page, section: Locator): Promise<void> {
  await expect(section.getByText("A save of this policy is still under way.")).toBeVisible();
  await expect(saveButton(section)).toBeDisabled();
  await expectFieldsLocked(section);
  expect(await answered(page, "savesAnswered")).not.toContain(DB_NAME);
}

/** The form shows what the server holds once the save is over. */
async function expectPolicyAfterSave(page: Page, section: Locator, failed: boolean): Promise<void> {
  const keep = failed ? 5 : 7;
  await expect(section.getByRole("combobox")).toHaveValue("revision");
  await expect(section.getByLabel("Revisions to keep")).toHaveValue(String(keep));
  await expect(saveButton(section)).toBeEnabled();
  expect(await storedPolicy(page)).toEqual({ mode: "revision", retainRevisions: keep });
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
    await expectFieldsLocked(section);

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
    await expectFieldsLocked(section);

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
    await expectFieldsLocked(section);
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
    const section = await moveSettingsTo(page, DB_NAME, OTHER_DB);
    await expect(section.getByLabel("Retention period")).toHaveValue("24h");
    expect(await answered(page, "readsAnswered")).not.toContain(DB_NAME);

    // Release the first database's read, and wait until it has been answered.
    await control(page, { held: [] });
    await expect.poll(() => answered(page, "readsAnswered")).toContain(DB_NAME);
    await expect(section.getByRole("combobox")).toHaveValue("period");
    await expect(section.getByLabel("Retention period")).toHaveValue("24h");
    await expect(saveButton(section)).toBeEnabled();
  });

  for (const fails of [false, true]) {
    test(`a save that ${fails ? "fails" : "ends"} after a switch leaves the new database's form alone`, async ({ page }) => {
      const first = await openSettings(page, DB_NAME);
      await expectStoredPolicyShown(first);
      await control(page, { heldSaves: [DB_NAME] });
      await first.getByLabel("Revisions to keep").fill("7");
      await saveButton(first).click();
      await expect(saveButton(first)).toBeDisabled();
      if (fails) await injectError(page, "DatabaseBinding.UpdateCompaction", "policy refused");

      // The held save does not make the new database's form busy.
      const section = await moveSettingsTo(page, DB_NAME, OTHER_DB);
      await expect(section.getByLabel("Retention period")).toHaveValue("24h");
      await expect(saveButton(section)).toBeEnabled();
      await expect(saveButton(section)).not.toHaveAttribute("aria-busy");

      await control(page, { heldSaves: [] });
      await expect.poll(() => answered(page, "savesAnswered")).toEqual([DB_NAME]);
      // The user still learns how it ended, and for which database.
      await expect(
        page.getByText(fails ? `policy refused (database "${DB_NAME}")` : `Compaction policy saved (database "${DB_NAME}")`),
      ).toBeVisible();
      await expect(section.getByTestId(/^outcome-/)).toHaveCount(0);
      await expect(section.getByRole("combobox")).toHaveValue("period");
      await expect(section.getByLabel("Retention period")).toHaveValue("24h");
      await expect(saveButton(section)).toBeEnabled();

      // The page is still the new database's: its save goes to that database.
      if (fails) await clearError(page, "DatabaseBinding.UpdateCompaction");
      await saveButton(section).click();
      await expect(section.getByTestId("outcome-success")).toBeVisible();
      await expect.poll(() => answered(page, "savesAnswered")).toEqual([DB_NAME, OTHER_DB]);
    });

    test(`back on a database whose save is under way, the form waits until it ${fails ? "fails" : "ends"}`, async ({ page }) => {
      await startHeldSave(page);

      // Another database does not wait for it.
      const other = await moveSettingsTo(page, DB_NAME, OTHER_DB);
      await expect(other.getByLabel("Retention period")).toHaveValue("24h");
      await saveButton(other).click();
      await expect(other.getByTestId("outcome-success")).toBeVisible();
      expect(await answered(page, "savesAnswered")).toEqual([OTHER_DB]);

      const section = await moveSettingsTo(page, OTHER_DB, DB_NAME);
      await expectWaitsForSave(page, section);
      await endHeldSave(page, fails);
      await expectPolicyAfterSave(page, section, fails);
    });

    test(`a tab opened again during a save waits until it ${fails ? "fails" : "ends"}`, async ({ page }) => {
      const left = await startHeldSave(page);
      const tabs = page.locator("main");
      await tabs.getByRole("tab", { name: "Data", exact: true }).click();
      await expect(left).toHaveCount(0);
      await tabs.getByRole("tab", { name: "Settings" }).click();

      const section = tabs.getByTestId("db-settings-compaction");
      await expectWaitsForSave(page, section);
      await endHeldSave(page, fails);
      await expectPolicyAfterSave(page, section, fails);
    });
  }
});

// ---------------------------------------------------------------------------
// Web mode: one REST client serves every connection profile
// ---------------------------------------------------------------------------

const SECOND = "https://second-server.test:9443";
const UNPREFIXED = /^\/(health|healthz|livez|readyz|ready|version)$/;
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
};

/**
 * Answers every API call to origin as a healthy server that holds DB_NAME with
 * a policy of `keep` revisions. A compaction save waits for holdSave.
 */
async function mockServer(
  page: Page,
  origin: string,
  keep: number,
  holdSave: Promise<void> = Promise.resolve(),
): Promise<void> {
  const info = { name: DB_NAME, backend: "pebble", status: "open" };
  let compaction: unknown = { mode: "revision", retainRevisions: keep };
  await page.route(
    (url) =>
      url.origin === origin &&
      (url.pathname.startsWith("/v1/") || url.pathname.startsWith("/kv/") || UNPREFIXED.test(url.pathname)),
    async (route: Route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS });
        return;
      }
      const path = new URL(request.url()).pathname;
      let body: unknown = { sealed: false, initialized: true, strategy: "none", hardware_backed: false };
      if (path === "/kv/scan") body = { pairs: {} };
      else if (path === "/kv/revision") body = { revision: 1 };
      else if (path === "/v1/databases/list") body = { databases: [info] };
      else if (path.endsWith("/compaction")) {
        await holdSave;
        ({ compaction } = request.postDataJSON() as { compaction: unknown });
        body = { ...info, compaction };
      } else if (path.includes("database")) body = { ...info, compaction };
      else if (path.includes("credentials")) body = { names: [], strategy: "manual" };
      else if (path.includes("health")) body = { status: "ok" };
      await route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify(body) });
    },
  );
}

/** Persists the built-in profile (the page origin, active) and "Second", at the second address. */
async function saveProfiles(page: Page, pageOrigin: string, second = SECOND): Promise<void> {
  const profile = (id: string, name: string, address: string): Record<string, unknown> => ({
    id,
    name,
    type: "external",
    external: { transport: "rest", address },
    createdAt: "2026-01-01T00:00:00Z",
  });
  const profiles = [
    { ...profile("self", "This Server", pageOrigin), builtin: true },
    profile("second", "Second", second),
  ];
  await page.addInitScript((value: string) => {
    localStorage.setItem("qrdb:profiles:v1", value);
    localStorage.setItem("qrdb:active-profile:v1", "self");
  }, JSON.stringify(profiles));
}

for (const [spelling, suffix] of [["the same address", ""], ["the address with a trailing slash", "/"]] as const) {
  webTest(`a save under way holds the form of another connection saved for ${spelling}`, async ({ page, baseURL }) => {
    const pageOrigin = new URL(baseURL ?? "https://127.0.0.1:5173").origin;
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mockServer(page, pageOrigin, 5, held);
    await saveProfiles(page, pageOrigin, pageOrigin + suffix);
    await page.goto("/");

    const first = await openSettings(page, DB_NAME);
    await expectStoredPolicyShown(first);
    await first.getByLabel("Revisions to keep").fill("7");
    const saveSent = page.waitForRequest((r) => r.method() === "PATCH" && r.url().startsWith(pageOrigin));
    await saveButton(first).click();
    await saveSent;

    await page.locator("aside").getByText("Second", { exact: true }).first().click();
    await expect(page.locator(".breadcrumbs").getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
    const section = await openSettings(page, DB_NAME);
    await expect(section.getByText("A save of this policy is still under way.")).toBeVisible();
    await expect(saveButton(section)).toBeDisabled();

    // Once the save ends, the form reads the policy it stored.
    release();
    await expect(section.getByLabel("Revisions to keep")).toHaveValue("7");
    await expect(saveButton(section)).toBeEnabled();
  });
}

webTest("a save under way on one connection does not hold the same-named database of another", async ({
  page,
  baseURL,
}) => {
  const pageOrigin = new URL(baseURL ?? "https://127.0.0.1:5173").origin;
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await mockServer(page, pageOrigin, 5, held);
  await mockServer(page, SECOND, 9);
  await saveProfiles(page, pageOrigin);
  await page.goto("/");

  const first = await openSettings(page, DB_NAME);
  await expectStoredPolicyShown(first);
  await first.getByLabel("Revisions to keep").fill("7");
  const saveSent = page.waitForRequest((r) => r.method() === "PATCH" && r.url().startsWith(pageOrigin));
  await saveButton(first).click();
  await saveSent;

  await page.locator("aside").getByText("Second", { exact: true }).first().click();
  await expect(page.locator(".breadcrumbs").getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
  const section = await openSettings(page, DB_NAME);
  await expect(section.getByLabel("Revisions to keep")).toHaveValue("9");
  await expect(saveButton(section)).toBeEnabled();

  // The first connection's save ends: the open form keeps its own policy.
  release();
  await expect(page.getByText(`(database "${DB_NAME}")`)).toBeVisible();
  await expect(section.getByLabel("Revisions to keep")).toHaveValue("9");
  await expect(saveButton(section)).toBeEnabled();
});
