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
 * Database creation wizard — the create step: recovering from a refused
 * create, leaving while a create is running, and what its progress list says.
 */

import {
  test,
  expect,
  secondLaunchEmbeddedState,
  injectError,
  clearError,
} from "./fixtures/wails-mock.ts";
import type { Page } from "@playwright/test";

const STEP_TIMEOUT = 10_000;
const CREATE = "DatabaseBinding.Create";

interface CapturedRequest {
  readonly name: string;
  readonly backend: string;
  readonly dataDir?: string;
  readonly barrier?: { readonly mode: string; readonly secret?: string };
}

/**
 * Records every create request, then lets the mock answer it. Like
 * `holdCreates`, it wraps the mock's bindings, so it is called once the app is
 * loaded: Playwright does not define the order of init scripts.
 */
async function captureCreates(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __createRequests: unknown[];
      go: { main: { DatabaseBinding: { Create: (req: unknown) => Promise<unknown> } } };
    };
    w.__createRequests = [];
    const binding = w.go.main.DatabaseBinding;
    const create = binding.Create;
    binding.Create = async (req: unknown) => {
      w.__createRequests.push(req);
      return create(req);
    };
  });
}

/**
 * Holds every create until `releaseCreate`. The mock's `holdCall` does not
 * reach DatabaseBinding.Create. List calls are counted, because completing
 * the wizard reloads the database list.
 */
async function holdCreates(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __heldCreate?: { open: () => void; done: Promise<unknown> };
      __listCalls: number;
      go: {
        main: {
          DatabaseBinding: {
            Create: (req: unknown) => Promise<unknown>;
            List: () => Promise<unknown>;
          };
        };
      };
    };
    const binding = w.go.main.DatabaseBinding;
    const { Create: create, List: list } = binding;
    w.__listCalls = 0;
    binding.List = async () => {
      w.__listCalls += 1;
      return list();
    };
    binding.Create = (req: unknown) => {
      let open = (): void => undefined;
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const done = gate.then(() => create(req));
      w.__heldCreate = { open, done };
      return done;
    };
  });
}

/** Waits until a create is held. */
async function expectCreateHeld(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __heldCreate?: unknown }).__heldCreate !== undefined),
    )
    .toBe(true);
}

/**
 * Lets the held create succeed and everything waiting on it run, and returns
 * how many times the database list was loaded meanwhile.
 */
async function releaseCreate(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const w = window as unknown as {
      __heldCreate: { open: () => void; done: Promise<unknown> };
      __listCalls: number;
    };
    const before = w.__listCalls;
    w.__heldCreate.open();
    await w.__heldCreate.done;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return w.__listCalls - before;
  });
}

async function createRequests(page: Page): Promise<CapturedRequest[]> {
  return page.evaluate(
    () => (window as unknown as { __createRequests: CapturedRequest[] }).__createRequests,
  );
}

async function expectStep(page: Page, heading: string): Promise<void> {
  await expect(page.getByRole("heading", { name: heading })).toBeVisible({ timeout: STEP_TIMEOUT });
}

async function next(page: Page): Promise<void> {
  await page.locator("main").getByRole("button", { name: "Next" }).click();
}

async function openWizard(page: Page): Promise<void> {
  await page.locator("aside").getByText("New Database").click();
  await expectStep(page, "Database Name & Engine");
}

async function fillPassphrase(page: Page, passphrase: string): Promise<void> {
  await page.locator("#db-barrier-passphrase").fill(passphrase);
  await page.locator("#db-barrier-passphrase-confirm").fill(passphrase);
}

/** Loads the app and walks a File database with a data directory to the review. */
async function walkToReview(page: Page, name: string, passphrase?: string): Promise<void> {
  await page.goto("/");
  await openWizard(page);
  await page.locator("#db-name").fill(name);
  await next(page);
  await expectStep(page, "Storage Backend");
  await page.locator('input[name="db-storage-backend"][value="file"]').check();
  await page.locator("#data-dir-input").fill("/srv/recovery");
  await next(page);
  await expectStep(page, "Protocols");
  await next(page);
  await expectStep(page, "Database Encryption Barrier");
  if (passphrase !== undefined) {
    await page.getByTestId("db-seal-mode-passphrase").click();
    await fillPassphrase(page, passphrase);
  }
  await next(page);
  await expectStep(page, "Review Configuration");
}

async function submit(page: Page): Promise<void> {
  await page.locator("main").getByRole("button", { name: "Create Database" }).click();
}

test.describe("Database Wizard - a refused create", () => {
  test.use({ mockState: secondLaunchEmbeddedState });

  test("Back returns to the review, and the corrected request is sent", async ({ page }) => {
    await walkToReview(page, "taken-name");
    await captureCreates(page);
    await injectError(page, CREATE, 'database: database already exists: "taken-name"');
    await submit(page);

    const main = page.locator("main");
    await expect(main.getByText(/database already exists/)).toBeVisible({ timeout: STEP_TIMEOUT });
    await expect(main.getByRole("button", { name: "Cancel" })).toBeVisible();
    await main.getByRole("button", { name: "Back" }).click();

    await expectStep(page, "Review Configuration");
    await expect(main.getByText("taken-name", { exact: true })).toBeVisible();

    // Back from the review to the name step: every choice is kept.
    for (const heading of ["Database Encryption Barrier", "Protocols", "Storage Backend"]) {
      await main.getByRole("button", { name: "Back" }).click();
      await expectStep(page, heading);
    }
    await expect(page.locator('input[name="db-storage-backend"][value="file"]')).toBeChecked();
    await expect(page.locator("#data-dir-input")).toHaveValue("/srv/recovery");
    await main.getByRole("button", { name: "Back" }).click();
    await expect(page.locator("#db-name")).toHaveValue("taken-name");
    await page.locator("#db-name").fill("free-name");
    for (const heading of [
      "Storage Backend",
      "Protocols",
      "Database Encryption Barrier",
      "Review Configuration",
    ]) {
      await next(page);
      await expectStep(page, heading);
    }
    await clearError(page, CREATE);
    await submit(page);

    await expect(page.getByTestId("database-wizard")).toBeHidden({ timeout: STEP_TIMEOUT });
    const requests = await createRequests(page);
    expect(requests.map((r) => r.name)).toEqual(["taken-name", "free-name"]);
    expect(requests[1]?.backend).toBe("file");
    expect(requests[1]?.dataDir).toBe("/srv/recovery");
  });

  test("Cancel leaves the wizard, and it opens empty the next time", async ({ page }) => {
    await walkToReview(page, "taken-name");
    await injectError(page, CREATE, 'database: database already exists: "taken-name"');
    await submit(page);

    const main = page.locator("main");
    await expect(main.getByText(/database already exists/)).toBeVisible({ timeout: STEP_TIMEOUT });
    await main.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByTestId("database-wizard")).toBeHidden();

    await openWizard(page);
    await expect(page.locator("#db-name")).toHaveValue("");
  });

  for (const [kind, asError] of [
    ["an Error without a message", true],
    ["an empty string", false],
  ] as const) {
    test(`refused with ${kind}, it still offers Back and Cancel`, async ({ page }) => {
      await walkToReview(page, "silent-db");
      await page.evaluate((rejectWithError) => {
        const w = window as unknown as {
          go: { main: { DatabaseBinding: { Create: () => Promise<unknown> } } };
        };
        w.go.main.DatabaseBinding.Create = () => Promise.reject(rejectWithError ? new Error("") : "");
      }, asError);
      await submit(page);

      const main = page.locator("main");
      await expect(main.getByRole("alert")).toHaveText("An unknown error occurred", { timeout: STEP_TIMEOUT });
      await expect(main.locator(".loading-spinner")).toHaveCount(0);
      await expect(main.getByRole("button", { name: "Cancel" })).toBeVisible();
      await main.getByRole("button", { name: "Back" }).click();
      await expectStep(page, "Review Configuration");
    });
  }

  test("with a passphrase barrier, Back asks for the passphrase again", async ({ page }) => {
    await walkToReview(page, "sealed-db", "first passphrase");
    await captureCreates(page);
    await injectError(page, CREATE, 'database: database already exists: "sealed-db"');
    await submit(page);

    const main = page.locator("main");
    await expect(main.getByText(/database already exists/)).toBeVisible({ timeout: STEP_TIMEOUT });
    await main.getByRole("button", { name: "Back" }).click();

    // The passphrase was cleared when the request was built, so the review
    // would send a barrier without one.
    await expectStep(page, "Database Encryption Barrier");
    await expect(page.locator("#db-barrier-passphrase")).toHaveValue("");
    await expect(main.getByRole("button", { name: "Next" })).toBeDisabled();
    await fillPassphrase(page, "second passphrase");
    await next(page);
    await expectStep(page, "Review Configuration");
    await clearError(page, CREATE);
    await submit(page);

    await expect(page.getByTestId("database-wizard")).toBeHidden({ timeout: STEP_TIMEOUT });
    const requests = await createRequests(page);
    expect(requests.map((r) => r.barrier?.secret)).toEqual(["first passphrase", "second passphrase"]);
  });
});

test.describe("Database Wizard - leaving while the create runs", () => {
  test.use({ mockState: secondLaunchEmbeddedState });

  test("the finished create does not move the user from where they went", async ({ page }) => {
    await walkToReview(page, "slow-db");
    await holdCreates(page);
    await submit(page);
    await expectCreateHeld(page);

    await page.locator("aside").getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.getByTestId("database-wizard")).toBeHidden();

    expect(await releaseCreate(page)).toBe(0);
    await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible();
    await expect(page.locator(".breadcrumbs").getByText("slow-db")).toBeHidden();
  });

  test("the finished create does not advance a wizard opened meanwhile", async ({ page }) => {
    await walkToReview(page, "slow-db");
    await holdCreates(page);
    await submit(page);
    await expectCreateHeld(page);

    await page.locator("aside").getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.getByTestId("database-wizard")).toBeHidden();
    await openWizard(page);
    await page.locator("#db-name").fill("next-db");

    expect(await releaseCreate(page)).toBe(0);
    await expectStep(page, "Database Name & Engine");
    await expect(page.locator("#db-name")).toHaveValue("next-db");
  });
});

test.describe("Database Wizard - the create progress list", () => {
  test.use({ mockState: secondLaunchEmbeddedState });

  test("names only the work the create does", async ({ page }) => {
    await walkToReview(page, "listed-db", "a passphrase");
    await holdCreates(page);
    await submit(page);
    await expectCreateHeld(page);

    // The server sets up the barrier within the create, and the wizard
    // checks nothing afterwards.
    const main = page.locator("main");
    await expect(main.getByText("Creating database...").first()).toBeVisible();
    await expect(main.getByText(/configuring|registering|verifying|saving/i)).toHaveCount(0);
    await expect(page.getByTestId("db-create-phases").locator(":scope > div")).toHaveText([
      "Preparing request...",
      "Creating database...",
      "Complete",
    ]);
  });
});
