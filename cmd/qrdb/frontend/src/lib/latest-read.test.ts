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

import { test, expect } from "@playwright/test";
import { latestRead } from "./latest-read.ts";

interface Held {
  resolve: (answer: string) => void;
  reject: (err: Error) => void;
}

/** A view whose reads the test answers by hand, in any order. */
function view(): { refresh: () => Promise<void>; held: Held[]; shown: { loading: boolean; answer: string; error: string } } {
  const held: Held[] = [];
  const shown = { loading: false, answer: "", error: "" };
  const refresh = latestRead(() => new Promise<string>((resolve, reject) => held.push({ resolve, reject })), {
    loading: (loading) => (shown.loading = loading),
    answer: (answer) => Object.assign(shown, { answer, error: "" }),
    failed: (err) => (shown.error = (err as Error).message),
  });
  return { refresh, held, shown };
}

test("a read that started before a change does not write the old leader back", async () => {
  const { refresh, held, shown } = view();
  const before = refresh();
  const after = refresh();
  held[1]?.resolve("leader 2");
  await after;
  held[0]?.resolve("leader 1");
  await before;
  expect(shown).toEqual({ loading: false, answer: "leader 2", error: "" });
});

test("an earlier read that ends first shows nothing and leaves the later one loading", async () => {
  const { refresh, held, shown } = view();
  const before = refresh();
  const after = refresh();
  held[0]?.resolve("leader 1");
  await before;
  expect(shown).toEqual({ loading: true, answer: "", error: "" });
  held[1]?.resolve("leader 2");
  await after;
  expect(shown).toEqual({ loading: false, answer: "leader 2", error: "" });
});

test("an earlier read that fails late shows no error", async () => {
  const { refresh, held, shown } = view();
  const before = refresh();
  const after = refresh();
  held[1]?.resolve("leader 2");
  await after;
  held[0]?.reject(new Error("no connection"));
  await before;
  expect(shown).toEqual({ loading: false, answer: "leader 2", error: "" });
});

test("the latest read shows its own error and its next answer clears it", async () => {
  const { refresh, held, shown } = view();
  const failing = refresh();
  held[0]?.reject(new Error("no connection"));
  await failing;
  expect(shown).toEqual({ loading: false, answer: "", error: "no connection" });
  const working = refresh();
  held[1]?.resolve("leader 1");
  await working;
  expect(shown).toEqual({ loading: false, answer: "leader 1", error: "" });
});
