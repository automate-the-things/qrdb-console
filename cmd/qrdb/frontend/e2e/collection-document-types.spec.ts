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

// What the document sheet sends: a whole number as a number, a JSON field as
// the value it spells, and nothing at all while a field or the body is wrong.

import type { Locator, Page } from "@playwright/test";
import { test, expect, secondLaunchEmbeddedState } from "./fixtures/wails-mock.ts";

const WHOLE_NUMBER = "Enter a whole number.";
const BAD_JSON = "Invalid JSON syntax.";

/** Records every document CollectionBinding.InsertDocument gets, then runs the mock's own. */
async function recordInserts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Insert = (req: { document: unknown }, ...rest: unknown[]) => Promise<unknown>;
    const w = window as unknown as {
      __inserted: unknown[];
      go: { main: { CollectionBinding: { InsertDocument: Insert } } };
    };
    w.__inserted = [];
    const binding = w.go.main.CollectionBinding;
    const original = binding.InsertDocument.bind(binding);
    binding.InsertDocument = (req, ...rest) => {
      w.__inserted.push(JSON.parse(JSON.stringify(req.document)));
      return original(req, ...rest);
    };
  });
}

async function inserted(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as unknown as { __inserted: unknown[] }).__inserted);
}

/** Opens the insert sheet of a new, empty collection. */
async function openInsertSheet(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.locator("aside").getByText("types-db").click();
  await page
    .getByRole("tablist", { name: "Database tools" })
    .getByText("Collections", { exact: true })
    .click();
  await page.getByRole("button", { name: "Create collection" }).click();
  await page.getByPlaceholder("Enter collection name").fill("typed");
  await page.getByRole("button", { name: "Create", exact: true }).last().click();
  await page.getByRole("button", { name: /typed/ }).first().click();
  await expect(page.getByTestId("collection-detail").getByRole("heading", { name: "typed" })).toBeVisible();
  await page.getByRole("button", { name: "Insert", exact: true }).click();
  const sheet = page.getByTestId("document-form-sheet");
  await expect(sheet.locator("#new-field-name")).toBeVisible();
  return sheet;
}

async function addField(sheet: Locator, name: string, type: string): Promise<Locator> {
  await sheet.locator("#new-field-name").fill(name);
  await sheet.locator("#new-field-type").selectOption(type);
  await sheet.getByRole("button", { name: "Add field" }).click();
  const field = sheet.locator(`#field-${name}`);
  await expect(field).toBeVisible();
  return field;
}

function insertButton(sheet: Locator): Locator {
  return sheet.getByRole("button", { name: "Insert", exact: true });
}

test.describe("Document field types", () => {
  test.use({
    mockState: {
      ...secondLaunchEmbeddedState,
      databases: [{ name: "types-db", backend: "pebble", status: "open" }],
    },
  });

  test.beforeEach(async ({ page }) => {
    await recordInserts(page);
  });

  test("a BIGINT field is sent as a number", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    await (await addField(sheet, "age", "BIGINT")).fill("31");
    await insertButton(sheet).click();

    await expect(page.getByText("Document inserted").first()).toBeVisible();
    expect(await inserted(page)).toEqual([{ age: 31 }]);
  });

  test("an emptied BIGINT field is sent as the number 0", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    const field = await addField(sheet, "age", "BIGINT");
    await field.fill("31");
    await field.fill("");
    await insertButton(sheet).click();

    await expect(page.getByText("Document inserted").first()).toBeVisible();
    expect(await inserted(page)).toEqual([{ age: 0 }]);
  });

  for (const wrong of ["1.5", "1e5"]) {
    test(`${wrong} in a BIGINT field is refused, not changed`, async ({ page }) => {
      const sheet = await openInsertSheet(page);
      const field = await addField(sheet, "age", "BIGINT");
      await field.press("ControlOrMeta+a");
      await field.pressSequentially(wrong);
      await insertButton(sheet).click();

      await expect(sheet.getByRole("alert")).toHaveText(WHOLE_NUMBER);
      await expect(insertButton(sheet)).toBeVisible();
      expect(await inserted(page)).toEqual([]);
    });
  }

  test("a number the browser cannot read is refused, and keeps its text", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    const field = await addField(sheet, "age", "BIGINT");
    await field.press("ControlOrMeta+a");
    await field.pressSequentially("1e");
    await insertButton(sheet).click();

    await expect(sheet.getByRole("alert")).toHaveText(WHOLE_NUMBER);
    expect(await inserted(page)).toEqual([]);

    // The text is still there to finish: "1e" becomes "12".
    await field.press("Backspace");
    await field.pressSequentially("2");
    await insertButton(sheet).click();
    await expect(page.getByText("Document inserted").first()).toBeVisible();
    expect(await inserted(page)).toEqual([{ age: 12 }]);
  });

  test("an invalid JSON field blocks the insert until it is corrected", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    const field = await addField(sheet, "meta", "JSON");
    await field.fill("{bad");
    await expect(sheet.getByRole("alert")).toHaveText(BAD_JSON);
    await insertButton(sheet).click();

    await expect(sheet.getByRole("alert")).toHaveText(BAD_JSON);
    await expect(field).toHaveValue("{bad");
    expect(await inserted(page)).toEqual([]);

    await field.fill('{"good": true}');
    await expect(sheet.getByRole("alert")).toHaveCount(0);
    await insertButton(sheet).click();
    await expect(page.getByText("Document inserted").first()).toBeVisible();
    expect(await inserted(page)).toEqual([{ meta: { good: true } }]);
  });

  test("removing the invalid field clears the block", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    await (await addField(sheet, "name", "VARCHAR")).fill("Eve");
    await (await addField(sheet, "meta", "JSON")).fill("{bad");
    await insertButton(sheet).click();
    await expect(sheet.getByRole("alert")).toHaveText(BAD_JSON);
    expect(await inserted(page)).toEqual([]);

    await sheet.getByRole("button", { name: "Remove field meta" }).click();
    await insertButton(sheet).click();
    await expect(page.getByText("Document inserted").first()).toBeVisible();
    expect(await inserted(page)).toEqual([{ name: "Eve" }]);
  });

  test("an invalid field keeps the sheet in Form mode", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    const field = await addField(sheet, "meta", "JSON");
    await field.fill("{bad");
    await sheet.getByRole("radio", { name: "JSON" }).click();

    await expect(sheet.getByRole("radio", { name: "Form" })).toBeChecked();
    await expect(field).toHaveValue("{bad");
    await expect(sheet.getByRole("alert")).toHaveText(BAD_JSON);

    await field.fill("[1]");
    await sheet.getByRole("radio", { name: "JSON" }).click();
    await expect(sheet.locator("#document-json")).toHaveValue(/"meta": \[/);
  });

  test("an invalid body keeps the sheet in JSON mode", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    await (await addField(sheet, "name", "VARCHAR")).fill("Eve");
    await sheet.getByRole("radio", { name: "JSON" }).click();
    const body = sheet.locator("#document-json");
    await body.fill('{"name": "Ada"');
    await sheet.getByRole("radio", { name: "Form" }).click();

    await expect(sheet.getByRole("radio", { name: "JSON" })).toBeChecked();
    await expect(body).toHaveValue('{"name": "Ada"');
    await expect(sheet.getByRole("alert")).toHaveText(BAD_JSON);
    await insertButton(sheet).click();
    await expect(sheet.getByRole("alert")).toHaveText(BAD_JSON);
    expect(await inserted(page)).toEqual([]);

    await body.fill('{"name": "Ada"}');
    await sheet.getByRole("radio", { name: "Form" }).click();
    await expect(sheet.locator("#field-name")).toHaveValue("Ada");
  });
});
