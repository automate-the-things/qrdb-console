/**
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
 *
 * Changes the shared mock's bindings before the app's scripts run. Playwright
 * does not promise the order in which init scripts run, so a script that reads
 * window.go fails when it runs before the mock's.
 */

import type { Page } from "@playwright/test";

/** The bindings the shared mock sets as window.go. */
export interface MockGo {
  main: Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>>;
}

/**
 * Applies `wraps`, in the order given, to the mock's bindings on every later
 * navigation: at once when the mock has set window.go, otherwise as it sets it.
 * Each wrap runs in the browser, so it must be self-contained; `arg` reaches it
 * as JSON. Wraps that build on each other belong in one call.
 */
export async function wrapBindings<A = undefined>(
  page: Page,
  wraps: ((go: MockGo, arg: A) => void)[],
  arg?: A,
): Promise<void> {
  const install = (all: ((go: MockGo, arg: A) => void)[], a: A): void => {
    const w = window as unknown as { go?: MockGo };
    const apply = (go: MockGo): void => all.forEach((wrap) => wrap(go, a));
    if (w.go) {
      apply(w.go);
      return;
    }
    // Another call may be waiting for the mock too: keep its wraps.
    const waiting = Object.getOwnPropertyDescriptor(w, "go")?.set;
    Object.defineProperty(w, "go", {
      configurable: true,
      enumerable: true,
      get: () => undefined,
      set: (go: MockGo) => {
        waiting?.(go);
        Object.defineProperty(w, "go", { configurable: true, enumerable: true, writable: true, value: go });
        apply(go);
      },
    });
  };
  // A function cannot be an init script's argument, so the script is text.
  const sources = wraps.map((wrap) => `(${wrap.toString()})`).join(", ");
  await page.addInitScript({ content: `(${install.toString()})([${sources}], ${JSON.stringify(arg)});` });
}
