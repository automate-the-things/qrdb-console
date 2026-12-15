// Copyright 2026 Jeremy Hahn
// SPDX-License-Identifier: Apache-2.0

// No Svelte template carries a regex backreference written out as text. The
// review of #3 found `$1` committed before both `{@html rendered}` sites in
// DataTableCell.svelte, where Svelte would show it in every custom-rendered
// cell. Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("..", import.meta.url));
const svelteFiles = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".svelte"));

// A line whose first token is $1, $2, ...: a replacement's backreference.
const backreference = /^\s*\$\d/;

test("no Svelte template line starts with a literal backreference", () => {
  assert.ok(svelteFiles.length > 0);
  for (const file of svelteFiles) {
    readFileSync(`${src}/${file}`, "utf8")
      .split("\n")
      .forEach((line, i) => assert.doesNotMatch(line, backreference, `${file}:${i + 1}`));
  }
});

test("DataTableCell renders its markup bare, inline and in the tooltip", () => {
  const cell = readFileSync(`${src}/components/core/DataTable/DataTableCell.svelte`, "utf8");
  const sites = cell.split("\n").filter((line) => line.includes("{@html rendered}"));
  assert.equal(sites.length, 2);
  for (const line of sites) assert.match(line, /^\s*\{@html rendered\}$/);
});
