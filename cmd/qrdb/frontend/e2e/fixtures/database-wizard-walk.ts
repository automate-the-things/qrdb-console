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

// Walks the database wizard, the one way to create a database, from the
// databases page to the review step's submit.

import { expect, type Page } from "@playwright/test";

const STEP_TIMEOUT = 10_000;

/** Options for walkDatabaseWizard. */
export interface WizardWalkOptions {
  /** Turn the MySQL wire protocol on at the protocols step. */
  readonly mysql?: boolean;
  /** Turn the PostgreSQL wire protocol on at the protocols step. */
  readonly postgresql?: boolean;
}

/**
 * Opens the database wizard from the databases page ("Create database" in
 * main), then creates a standalone database named name with no barrier.
 */
export async function walkDatabaseWizard(page: Page, name: string, opts: WizardWalkOptions = {}): Promise<void> {
  const main = page.locator("main");
  await main.getByRole("button", { name: "Create database" }).first().click();
  await expect(page.locator("#db-name")).toBeVisible({ timeout: STEP_TIMEOUT });
  await page.locator("#db-name").fill(name);
  await main.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("heading", { name: "Storage Backend" })).toBeVisible({ timeout: STEP_TIMEOUT });
  await main.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("heading", { name: /SQL Wire Protocols|Protocols/i })).toBeVisible({
    timeout: STEP_TIMEOUT,
  });
  if (opts.mysql === true) await main.getByText("MySQL", { exact: true }).click();
  if (opts.postgresql === true) await main.getByText("PostgreSQL", { exact: true }).click();
  await main.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("heading", { name: "Database Encryption Barrier" })).toBeVisible({
    timeout: STEP_TIMEOUT,
  });
  await main.getByText("None", { exact: true }).first().click();
  await main.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("heading", { name: "Review Configuration" })).toBeVisible({ timeout: STEP_TIMEOUT });
  await main.getByRole("button", { name: "Create Database" }).click();
}
