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

// Unit tests for the browser tests' wrapBindings (e2e/fixtures): the init
// script it generates, run in both orders relative to the mock's own script.
// They are here because the unit tier collects only files under src/.
// Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { test, type Page } from "@playwright/test";
import assert from "node:assert/strict";
import { createContext, runInContext } from "node:vm";
import { wrapBindings, type MockGo } from "../../e2e/fixtures/wrap-bindings.ts";

/** Stands in for the shared mock's init script. */
const MOCK = `window.go = { main: { App: { Name: async () => "mock" } } };`;
/** The app's first binding call. */
const FIRST_CALL = `window.go.main.App.Name()`;

/** Prefixes what the binding answered before, so the order of wraps shows. */
function prefix(go: MockGo, arg: string): void {
  const app = go.main["App"]!;
  const before = app["Name"]!;
  app["Name"] = async () => `${arg}(${String(await before())})`;
}

function outer(go: MockGo): void {
  const app = go.main["App"]!;
  const before = app["Name"]!;
  app["Name"] = async () => `outer(${String(await before())})`;
}

/** The init script one wrapBindings call hands to the page. */
async function scriptOf(wraps: ((go: MockGo, arg: string) => void)[], arg: string): Promise<string> {
  const scripts: string[] = [];
  const page = {
    addInitScript: async (script: { content: string }): Promise<void> => {
      scripts.push(script.content);
    },
  };
  await wrapBindings(page as unknown as Page, wraps, arg);
  assert.equal(scripts.length, 1);
  return scripts[0]!;
}

/** Runs the scripts in a fresh window, in order, then the first call. */
async function firstCall(scripts: string[]): Promise<unknown> {
  const context = createContext({});
  runInContext("globalThis.window = globalThis;", context);
  for (const script of scripts) runInContext(script, context);
  return runInContext(FIRST_CALL, context) as Promise<unknown>;
}

test("the first call sees the override when the script runs after the mock's", async () => {
  assert.equal(await firstCall([MOCK, await scriptOf([prefix, outer], "a")]), "outer(a(mock))");
});

test("the first call sees the override when the script runs before the mock's", async () => {
  assert.equal(await firstCall([await scriptOf([prefix, outer], "a"), MOCK]), "outer(a(mock))");
});

test("two scripts waiting for the mock both apply, in the order they ran", async () => {
  const first = await scriptOf([prefix], "a");
  const second = await scriptOf([prefix], "b");
  assert.equal(await firstCall([first, second, MOCK]), "b(a(mock))");
});
