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
const NOT_EXACT =
  "This number cannot be saved exactly. Enter a whole number from -9007199254740991 to 9007199254740991, " +
  "or write it as text, in quotes, in the JSON editor.";
const NUMBER = "Enter a number.";
const BAD_JSON = "Invalid JSON syntax.";

/** Records every document CollectionBinding is asked to insert or update, then runs the mock's own. */
async function recordWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Write = (req: { document: unknown }, ...rest: unknown[]) => Promise<unknown>;
    const w = window as unknown as {
      __inserted: unknown[];
      __updated: unknown[];
      go: { main: { CollectionBinding: { InsertDocument: Write; UpdateDocument: Write } } };
    };
    w.__inserted = [];
    w.__updated = [];
    const binding = w.go.main.CollectionBinding;
    const recorded = (original: Write, log: unknown[]): Write => (req, ...rest) => {
      log.push(JSON.parse(JSON.stringify(req.document)));
      return original(req, ...rest);
    };
    binding.InsertDocument = recorded(binding.InsertDocument.bind(binding), w.__inserted);
    binding.UpdateDocument = recorded(binding.UpdateDocument.bind(binding), w.__updated);
  });
}

async function inserted(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as unknown as { __inserted: unknown[] }).__inserted);
}

async function updated(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as unknown as { __updated: unknown[] }).__updated);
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

/** Stores a document in the new collection and opens it for editing. */
async function openEditSheet(page: Page, document: Record<string, unknown>): Promise<Locator> {
  const sheet = await openInsertSheet(page);
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await page.evaluate((doc) => {
    type Insert = (req: { database: string; collection: string; document: unknown }) => Promise<unknown>;
    const w = window as unknown as { go: { main: { CollectionBinding: { InsertDocument: Insert } } } };
    return w.go.main.CollectionBinding.InsertDocument({ database: "types-db", collection: "typed", document: doc });
  }, document);
  await page.getByRole("button", { name: "Refresh documents" }).click();
  await page.getByTestId("document-table").getByRole("row").nth(1).click();
  await page.getByTestId("document-detail-sheet").getByRole("button", { name: "Edit" }).click();
  await expect(sheet.locator("#document-edit-id")).toBeVisible();
  return sheet;
}

/** Replaces the text of a field one key at a time, as a user does. */
async function retype(field: Locator, text: string): Promise<void> {
  await field.press("ControlOrMeta+a");
  await field.pressSequentially(text);
}

function saveButton(sheet: Locator): Locator {
  return sheet.getByRole("button", { name: "Save", exact: true });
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
    await recordWrites(page);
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

  for (const wrong of ["9007199254740993", "-9007199254740992"]) {
    test(`${wrong} in a BIGINT field is refused, not stored as text`, async ({ page }) => {
      const sheet = await openInsertSheet(page);
      const field = await addField(sheet, "age", "BIGINT");
      await field.fill(wrong);
      await insertButton(sheet).click();

      await expect(sheet.getByRole("alert")).toHaveText(NOT_EXACT);
      await expect(field).toHaveValue(wrong);
      expect(await inserted(page)).toEqual([]);
    });
  }

  test("the largest exact whole number in a BIGINT field is sent as a number", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    await (await addField(sheet, "age", "BIGINT")).fill("9007199254740991");
    await insertButton(sheet).click();

    await expect(page.getByText("Document inserted").first()).toBeVisible();
    expect(await inserted(page)).toEqual([{ age: 9007199254740991 }]);
  });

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

  for (const wrong of ["1e", "1e400", "1e-400"]) {
    test(`${wrong} in a DOUBLE field is refused on insert until it is corrected`, async ({ page }) => {
      const sheet = await openInsertSheet(page);
      const field = await addField(sheet, "price", "DOUBLE");
      await retype(field, wrong);
      await insertButton(sheet).click();

      await expect(sheet.getByRole("alert")).toHaveText(NUMBER);
      expect(await inserted(page)).toEqual([]);

      await retype(field, "1e5");
      await expect(sheet.getByRole("alert")).toHaveCount(0);
      await insertButton(sheet).click();
      await expect(page.getByText("Document inserted").first()).toBeVisible();
      expect(await inserted(page)).toEqual([{ price: 100000 }]);
    });
  }

  for (const zero of ["0", "-0", "0.0", "0e5"]) {
    test(`${zero} in a DOUBLE field is sent as the number 0`, async ({ page }) => {
      const sheet = await openInsertSheet(page);
      const field = await addField(sheet, "price", "DOUBLE");
      await field.fill("2.5");
      await retype(field, zero);
      await insertButton(sheet).click();

      await expect(page.getByText("Document inserted").first()).toBeVisible();
      expect(await inserted(page)).toEqual([{ price: 0 }]);
    });
  }

  test("every way to write zero is accepted in a JSON field", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    await (await addField(sheet, "meta", "JSON")).fill("[0, -0, 0.0, 0e5]");
    await insertButton(sheet).click();

    await expect(page.getByText("Document inserted").first()).toBeVisible();
    expect(await inserted(page)).toEqual([{ meta: [0, 0, 0, 0] }]);
  });

  test("an emptied DOUBLE field is sent as the number 0", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    const field = await addField(sheet, "price", "DOUBLE");
    await field.fill("2.5");
    await field.fill("");
    await insertButton(sheet).click();

    await expect(page.getByText("Document inserted").first()).toBeVisible();
    expect(await inserted(page)).toEqual([{ price: 0 }]);
  });

  test("a DOUBLE the browser cannot read is refused on edit until it is corrected", async ({ page }) => {
    const sheet = await openEditSheet(page, { price: 1.5 });
    const field = sheet.locator("#field-price");
    await retype(field, "2e");
    await saveButton(sheet).click();

    await expect(sheet.getByRole("alert")).toHaveText(NUMBER);
    expect(await updated(page)).toEqual([]);

    // The field was a DOUBLE when the sheet opened and stays one: the "2" on
    // the way to "2.5" does not turn it into a whole-number field.
    await retype(field, "2.5");
    await expect(sheet.getByRole("alert")).toHaveCount(0);
    await saveButton(sheet).click();
    await expect.poll(() => updated(page)).toEqual([{ price: 2.5 }]);
  });

  test("a DOUBLE the schema does not name stays one while it is retyped", async ({ page }) => {
    const sheet = await openEditSheet(page, { price: 1.5 });
    // Typed a key at a time, the text is "2" on the way to "2.5".
    await retype(sheet.locator("#field-price"), "2.5");
    await expect(sheet.getByRole("alert")).toHaveCount(0);
    await saveButton(sheet).click();
    await expect.poll(() => updated(page)).toEqual([{ price: 2.5 }]);
  });

  const changedNumbers: { literal: string; text: string }[] = [
    { literal: "9007199254740993", text: '{"id": 9007199254740993}' },
    { literal: "-9007199254740993", text: '[{"deep": [1, -9007199254740993]}]' },
    { literal: "9007199254740993.0", text: '{"id": 9007199254740993.0}' },
    { literal: "9.007199254740993e15", text: '{"id": 9.007199254740993e15}' },
    { literal: "9007199254740993e0", text: '{"id": 9007199254740993e0}' },
    { literal: "90071992547409930e-1", text: '{"id": 90071992547409930e-1}' },
    { literal: "1e400", text: '{"id": 1e400}' },
    { literal: "-1e400", text: "-1e400" },
    { literal: "1e-400", text: '{"id": 1e-400}' },
    { literal: "-0.5E-400", text: "[0, -0.5E-400]" },
  ];
  for (const { literal, text } of changedNumbers) {
    test(`a JSON field with ${text} is refused on insert, and names the number`, async ({ page }) => {
      const sheet = await openInsertSheet(page);
      const field = await addField(sheet, "meta", "JSON");
      await field.fill(text);
      await insertButton(sheet).click();

      await expect(sheet.getByRole("alert")).toHaveText(
        `The number ${literal} cannot be saved exactly. Write it as text, in quotes.`,
      );
      await expect(field).toHaveValue(text);
      expect(await inserted(page)).toEqual([]);

      await field.fill('{"id": "9007199254740993", "q": "a \\" 1e400", "n": 9007199254740991, "d": [0.1, -2.5e3]}');
      await expect(sheet.getByRole("alert")).toHaveCount(0);
      await insertButton(sheet).click();
      await expect(page.getByText("Document inserted").first()).toBeVisible();
      expect(await inserted(page)).toEqual([
        { meta: { id: "9007199254740993", q: 'a " 1e400', n: 9007199254740991, d: [0.1, -2500] } },
      ]);
    });
  }

  // Each is read as a whole number outside the safe range, but is not one.
  const largeFractions: { literal: string; read: number }[] = [
    { literal: "9007199254740991.5", read: 9007199254740992 },
    { literal: "-9007199254740991.50", read: -9007199254740992 },
    { literal: "90071992547409915e-1", read: 9007199254740992 },
    { literal: "900719925474099.15e1", read: 9007199254740992 },
  ];
  for (const { literal, read } of largeFractions) {
    test(`the fraction ${literal} in a JSON field is accepted, and rounded`, async ({ page }) => {
      const sheet = await openInsertSheet(page);
      await (await addField(sheet, "meta", "JSON")).fill(`{"n": ${literal}}`);
      await insertButton(sheet).click();

      await expect(page.getByText("Document inserted").first()).toBeVisible();
      expect(await inserted(page)).toEqual([{ meta: { n: read } }]);
    });
  }

  test("a fraction with a long run of zeros before its last digit is accepted", async ({ page }) => {
    const sheet = await openInsertSheet(page);
    await (await addField(sheet, "meta", "JSON")).fill(`{"n": 1.${"0".repeat(100_000)}1}`);
    await insertButton(sheet).click();

    await expect(page.getByText("Document inserted").first()).toBeVisible();
    expect(await inserted(page)).toEqual([{ meta: { n: 1 } }]);
  });

  for (const literal of ["9007199254740993", "9007199254740993.0", "9.007199254740993e15"]) {
    test(`the JSON number ${literal} is refused on edit until it is corrected`, async ({ page }) => {
      const sheet = await openEditSheet(page, { meta: { id: 1 } });
      const field = sheet.locator("#field-meta");
      await field.fill(`{"id": ${literal}}`);
      await saveButton(sheet).click();

      await expect(sheet.getByRole("alert")).toHaveText(
        `The number ${literal} cannot be saved exactly. Write it as text, in quotes.`,
      );
      expect(await updated(page)).toEqual([]);

      await field.fill('{"id": 2}');
      await saveButton(sheet).click();
      await expect.poll(() => updated(page)).toEqual([{ meta: { id: 2 } }]);
    });
  }

  test("a stored JSON field that is not touched is saved as it was", async ({ page }) => {
    // 1e20 is shown as a whole number the field would refuse if it were typed.
    const meta = { big: 1e20, id: "9007199254740993", d: 0.1 };
    const sheet = await openEditSheet(page, { meta, name: "Eve" });
    await sheet.locator("#field-name").fill("Ada");
    await saveButton(sheet).click();
    await expect.poll(() => updated(page)).toEqual([{ meta, name: "Ada" }]);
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
