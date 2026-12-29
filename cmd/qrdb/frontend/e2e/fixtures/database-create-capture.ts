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
 * Changes a spec makes to the mocked Wails bindings before the app boots: any
 * patch, a Raft-mode server, and a record of the requests the app sends to
 * DatabaseBinding.Create, so a spec can assert what a wizard actually asked
 * the server for rather than only what it showed.
 */

import { expect, type Page } from "@playwright/test";

const DEFAULT_TIMEOUT = 10_000;

type MockedBinding = Record<string, unknown>;

/** The mocked bindings (window.go.main) that specs change. */
export interface MockedBindings {
  ConnectionManagerBinding: MockedBinding;
  DatabaseBinding: MockedBinding;
  EmbeddedServerBinding: MockedBinding;
}

const PATCH_FAILED = "mocked bindings not patched: ";

/**
 * Runs in the page. Applies the patch to window.go at once if the mock is
 * there, or at the moment the mock assigns it. A patch that never ran, or
 * that threw, is an uncaught error once the document is parsed.
 */
function applyPatch<A>(
  patch: (main: MockedBindings, arg: A) => void,
  arg: A,
  errorPrefix: string,
): void {
  const w = window as unknown as { go?: { main: MockedBindings } };
  let failure = "window.go was never set";
  const apply = (go: { main: MockedBindings }): void => {
    try {
      patch(go.main, arg);
      failure = "";
    } catch (err) {
      failure = String(err);
    }
  };

  if (w.go !== undefined) {
    apply(w.go);
  } else {
    // Another patch may be waiting for the mock too: it goes first.
    const earlier = Object.getOwnPropertyDescriptor(window, "go")?.set;
    Object.defineProperty(window, "go", {
      configurable: true,
      get: () => undefined,
      set: (go: { main: MockedBindings }) => {
        earlier?.call(window, go);
        Object.defineProperty(window, "go", {
          configurable: true,
          enumerable: true,
          writable: true,
          value: go,
        });
        apply(go);
      },
    });
  }

  window.addEventListener("DOMContentLoaded", () => {
    if (failure !== "") throw new Error(errorPrefix + failure);
  });
}

/**
 * Changes the mocked Wails bindings before the app boots. Call it before
 * page.goto. Playwright does not define the order in which init scripts run,
 * so the patch works whether it runs before or after the mock's own script,
 * and the test fails if it could not be applied.
 *
 * `patch` runs in the page: it sees only its arguments, never the spec's
 * scope, and `arg` must be JSON.
 */
export async function patchBindings<A = undefined>(
  page: Page,
  patch: (main: MockedBindings, arg: A) => void,
  arg?: A,
): Promise<void> {
  page.on("pageerror", (err) => {
    if (err.message.startsWith(PATCH_FAILED)) {
      expect.soft(err.message, "a change to the mocked bindings was lost").toBe("");
    }
  });
  await page.addInitScript({
    content: `(${applyPatch.toString()})(${patch.toString()}, ${JSON.stringify(arg)}, ${JSON.stringify(PATCH_FAILED)});`,
  });
}

/** Makes the mocked active connection a Raft-mode server. */
export async function presentRaftServer(page: Page): Promise<void> {
  await patchBindings(page, (main) => {
    const connections = main.ConnectionManagerBinding;
    connections.GetActiveProfileID = async () => "raft-profile";
    connections.ListProfiles = async () => [
      {
        id: "raft-profile",
        name: "Raft Server",
        type: "embedded",
        serverMode: "raft",
        embedded: {
          raftEnabled: true,
          dataDir: "/data",
          sealConfig: { mode: "none" },
        },
        createdAt: new Date().toISOString(),
      },
    ];
    connections.GetState = async () => ({
      profileId: "raft-profile",
      status: "connected",
      isEmbedded: true,
    });
  });
}

/**
 * Wraps the mocked DatabaseBinding.Create so every request it is called with
 * is recorded (as a JSON copy). With `fail`, the call throws after recording,
 * as a server refusal would. Call it before page.goto.
 */
export async function captureDatabaseCreates(
  page: Page,
  options: { fail?: boolean } = {},
): Promise<void> {
  await patchBindings(
    page,
    (main, failCreate: boolean) => {
      const captured: unknown[] = [];
      (window as unknown as Record<string, unknown>).__capturedDbCreateRequests = captured;
      const db = main.DatabaseBinding;
      if (typeof db.Create !== "function") {
        throw new Error("DatabaseBinding.Create is not mocked");
      }
      const orig = db.Create as (...args: unknown[]) => Promise<unknown>;
      db.Create = async (...args: unknown[]): Promise<unknown> => {
        captured.push(JSON.parse(JSON.stringify(args[0])));
        if (failCreate) {
          throw new Error("database: barrier refused for this database");
        }
        return orig(...args);
      };
    },
    options.fail ?? false,
  );
}

/** Returns the create requests recorded so far, without waiting. */
export async function databaseCreatesSoFar(
  page: Page,
): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    () =>
      (window as unknown as Record<string, unknown>)
        .__capturedDbCreateRequests as Record<string, unknown>[],
  );
}

/** Waits until at least one create request is recorded, then returns them all. */
export async function capturedDatabaseCreates(
  page: Page,
  timeout: number = DEFAULT_TIMEOUT,
): Promise<Record<string, unknown>[]> {
  await page.waitForFunction(
    () =>
      ((window as unknown as Record<string, unknown>)
        .__capturedDbCreateRequests as unknown[]).length > 0,
    undefined,
    { timeout },
  );
  return databaseCreatesSoFar(page);
}
