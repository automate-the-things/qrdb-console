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

// Unit tests for the test tiers' wiring: the make targets their comments and
// messages name, the reports they write, the scripts that run them, and the
// stores no file imports.
// Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const thisFile = fileURLToPath(import.meta.url);
const frontendDir = fileURLToPath(new URL("../../", import.meta.url));
const repoDir = fileURLToPath(new URL("../../../../../", import.meta.url));
const storesDir = join(frontendDir, "src", "stores");

const read = (path: string): string => readFileSync(path, "utf8");

/** The TypeScript, JavaScript and Svelte files under dir, this file left out. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(ts|js|svelte)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => path !== thisFile);
}

const treeFiles = [...sourceFiles(join(frontendDir, "src")), ...sourceFiles(join(frontendDir, "e2e"))];
const configFiles = readdirSync(frontendDir)
  .filter((name) => /^playwright.*\.ts$/.test(name))
  .map((name) => join(frontendDir, name));

const scripts = (JSON.parse(read(join(frontendDir, "package.json"))) as { scripts: Record<string, string> }).scripts;

/** Every target the makefile text defines; one rule line can name several. */
function makeTargets(makefile: string): string[] {
  return [...makefile.matchAll(/^([\w. -]+?) *:(?!=)/gm)].flatMap((rule) => rule[1]!.split(/ +/));
}

/** Every hyphenated target the text names as `make <target>`, also when a comment line breaks after `make`. */
function namedTargets(text: string): string[] {
  return [...text.matchAll(/\bmake(?:\s*\n\s*(?:\*|\/\/))?\s+(_?[a-z0-9]+(?:-[a-z0-9]+)+)/g)].map((match) => match[1]!);
}

/** The absolute paths, without `.ts`, of the local modules a file imports. */
function importedModules(file: string): string[] {
  return [...read(file).matchAll(/\b(?:from|import)\s*\(?\s*(["'`])([^"'`]+)\1/g)].flatMap((match) => {
    const specifier = match[2]!.replace(/\.ts$/, "");
    if (specifier.startsWith("$stores/")) return [join(storesDir, specifier.slice("$stores/".length))];
    if (specifier.startsWith("/src/")) return [join(frontendDir, specifier)];
    return specifier.startsWith(".") ? [resolve(dirname(file), specifier)] : [];
  });
}

test("every hyphenated make target the front end names exists", () => {
  const targets = new Set([
    ...makeTargets(read(join(repoDir, "Makefile"))),
    ...makeTargets(read(join(repoDir, "build", "web.mk"))),
  ]);
  assert.ok(targets.has("lint") && targets.has("typecheck") && targets.has("deps-tar"), [...targets].join(" "));

  const missing = [...configFiles, ...treeFiles].flatMap((file) =>
    namedTargets(read(file))
      .filter((target) => !targets.has(target))
      .map((target) => `${relative(frontendDir, file)}: make ${target}`),
  );
  assert.deepEqual(missing, []);
});

test("git ignores every report directory a Playwright configuration writes", () => {
  const ignored = new Set(read(join(repoDir, ".gitignore")).split("\n"));
  const folders = configFiles.flatMap((file) =>
    [...read(file).matchAll(/outputFolder:\s*"([^"]+)"/g)].map((match) => match[1]!),
  );
  assert.ok(folders.length > 0, "no configuration names an outputFolder");
  assert.deepEqual(
    folders.filter((folder) => !ignored.has(`cmd/qrdb/frontend/${folder}/`)),
    [],
  );
});

for (const tag of ["desktop", "qrdb_console"]) {
  test(`the desktop tier builds with the ${tag} tag by default`, () => {
    const config = read(join(frontendDir, "playwright.desktop.config.ts"));
    const tags = /\["QRDB_DESKTOP_TAGS"\]\s*\?\?\s*"([^"]+)"/.exec(config)?.[1]?.split(/\s+/);
    assert.ok(tags?.includes(tag), `default tags: ${tags?.join(" ")}`);
  });
}

for (const [script, config] of [
  ["test:e2e:real", "playwright.real.config.ts"],
  ["test:e2e:dom", "playwright.dom.config.ts"],
] as const) {
  test(`npm run ${script} runs ${config}`, () => {
    assert.equal(scripts[script], `playwright test --config=${config}`);
  });
}

test("npm run e2e runs the real API tier after the build", () => {
  const steps = scripts["e2e"]!.split("&&").map((step) => step.trim());
  const build = steps.indexOf("npm run build");
  assert.ok(build >= 0, scripts["e2e"]);
  assert.ok(steps.indexOf("npm run test:e2e:real") > build, scripts["e2e"]);
});

test("every store is imported by another file", () => {
  const imported = new Set(
    treeFiles.flatMap((file) => importedModules(file).filter((module) => `${module}.ts` !== file)),
  );
  const unused = readdirSync(storesDir)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .filter((name) => !imported.has(join(storesDir, name.replace(/\.ts$/, ""))));
  assert.deepEqual(unused, []);
});
