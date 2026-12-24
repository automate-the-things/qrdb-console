// Copyright 2026 Jeremy Hahn
// SPDX-License-Identifier: Apache-2.0

// The build reads only files this repository carries, and one Node pin. The
// review of #3 found the change depending on files it did not show
// (build/web.mk, scripts/tool-pins.sh), the removed .deps/, .nvmrc and
// scripts/fetch-sdk.sh still described, and a comment naming the
// devcontainer's Node 20 after engines pinned another. Run with `make test`
// (Playwright's unit tier, playwright.unit.config.ts).

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const frontend = fileURLToPath(new URL("../..", import.meta.url));
const root = fileURLToPath(new URL("../../../../..", import.meta.url));
const read = (path: string) => readFileSync(path, "utf8");

// The value of `export NAME=value` in a shell pin file.
function pin(file: string, name: string): string {
  const match = read(file).match(new RegExp(`^export ${name}=(\\S*)$`, "m"));
  assert.ok(match, `${file} sets ${name}`);
  return match[1] ?? "";
}

test("every file the Makefile includes is in the repository", () => {
  const includes = [...read(`${root}/Makefile`).matchAll(/^include (\S+)$/gm)].map((m) => m[1]);
  assert.deepEqual(includes, ["build/web.mk"]);
  for (const file of includes) assert.ok(existsSync(`${root}/${file}`), file);
  assert.ok(existsSync(`${root}/scripts/tool-pins.sh`));
  assert.ok(existsSync(`${root}/scripts/core-pins.sh`));
});

test("the removed SDK fetch and Node pin stay removed", () => {
  for (const path of [".deps", ".nvmrc", "scripts/fetch-sdk.sh", `${frontend}/.nvmrc`]) {
    assert.ok(!existsSync(path.startsWith("/") ? path : `${root}/${path}`), path);
  }
});

test("package.json pins the Node and npm of scripts/tool-pins.sh", () => {
  const pkg = JSON.parse(read(`${frontend}/package.json`));
  const pins = `${root}/scripts/tool-pins.sh`;
  assert.equal(pkg.engines.node, pin(pins, "NODE_VERSION"));
  assert.equal(pkg.packageManager, `npm@${pin(pins, "NPM_VERSION")}`);
});

test("the unit tier's config names no Node version of its own", () => {
  const config = read(`${frontend}/playwright.unit.config.ts`);
  assert.doesNotMatch(config, /Node \d/);
  assert.match(config, /scripts\/tool-pins\.sh/);
});

test("core-pins leaves the server unpinned while the version is none", () => {
  const pins = `${root}/scripts/core-pins.sh`;
  if (pin(pins, "CORE_SERVER_VERSION") !== "none") return;
  assert.equal(pin(pins, "CORE_SERVER_SHA256_X64"), "");
});
