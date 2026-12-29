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
 * The verifiable-logs page shows only the answer for the open log, and says
 * when a load failed: an answer for log "a" that arrives while log "b" is open,
 * or after "a" was opened again, is dropped, a failed list is not "No logs",
 * and a failed head offers Retry. A failed refresh marks the older data as old
 * and offers Retry too.
 */

import type { Page } from "@playwright/test";
import { test, expect, secondLaunchEmbeddedState, clearError, injectError } from "./fixtures/wails-mock.ts";

const LOAD_TIMEOUT = 10_000;
const LIST_FAILED = "Could not load the logs";
const HEAD_FAILED = "Could not read the head";
const LIST_OLD = "Could not refresh the logs. This is the last list that loaded.";
const HEAD_OLD = "Could not refresh the head. The size and root are from an earlier read.";

const vlogState = {
  ...secondLaunchEmbeddedState,
  databases: [{ name: "vlog-db", backend: "pebble", status: "open" }],
};

interface VlogGate {
  /** Makes calls of key ("Method:log") wait until release. */
  hold(key: string): void;
  /** Lets later calls of key through; the calls already held keep waiting. */
  pass(key: string): void;
  /** Lets the held calls of key answer, and waits until the page has drawn. */
  release(key: string): Promise<void>;
  /** Makes calls of key reject with message; null lifts it. */
  fail(key: string, message: string | null): void;
  /** Keys of the held calls that reached the binding. */
  readonly arrived: string[];
}

type GatedWindow = Window & { __VLOG_GATE__: VlogGate };

/**
 * Creates logs "a" and "b", puts a gate in front of the binding's per-log
 * methods, and gives them answers that are not empty. The gate holds the reply,
 * not the call: a held answer says what the server knew when it was asked. The
 * answers of Get, the proofs, SignHead and RotateKey carry the number of the
 * call, counted from 1 per method and log.
 */
async function gateVlogBinding(page: Page): Promise<void> {
  await page.evaluate(async () => {
    type Request = { log: string };
    type Method = (db: string, r: Request) => Promise<unknown>;
    const w = window as unknown as {
      go: { main: { VlogBinding: Record<string, Method> } };
      __VLOG_GATE__: VlogGate;
    };
    const binding = w.go.main.VlogBinding;
    for (const log of ["a", "b"]) await binding.Create?.("vlog-db", { log });

    const gates = new Map<string, { wait: Promise<void>; open: () => void; passing: boolean }>();
    const calls = new Map<string, number>();
    const failures = new Map<string, string>();
    const arrived: string[] = [];
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

    w.__VLOG_GATE__ = {
      arrived,
      hold(key) {
        let open = (): void => {};
        const wait = new Promise<void>((resolve) => {
          open = resolve;
        });
        gates.set(key, { wait, open, passing: false });
      },
      pass(key) {
        const gate = gates.get(key);
        if (gate) gate.passing = true;
      },
      async release(key) {
        gates.get(key)?.open();
        gates.delete(key);
        await frame();
        await frame();
      },
      fail(key, message) {
        if (message === null) failures.delete(key);
        else failures.set(key, message);
      },
    };

    const hashes = (count: number) => Array.from({ length: count }, () => "aGFzaA==");
    const answers: Record<string, (log: string, call: number) => unknown> = {
      Get: (log, call) => ({ entries: [{ index: 0, body: btoa(`entry of ${log}, call ${call}`) }] }),
      ProveInclusion: (_log, call) => ({ index: 0, size: 1, hashes: hashes(call) }),
      ProveConsistency: (_log, call) => ({ size1: 1, size2: 1, hashes: hashes(call) }),
      SignHead: (_log, call) => ({
        head: { size: 0, root: "", key_version: call, signature_type: "ed25519", signature: "" },
        checkpoint: "",
      }),
      RotateKey: (_log, call) => ({ key: { version: call, public_key: "cGsy" } }),
    };
    for (const method of ["Head", "Append", "Get", "ProveInclusion", "ProveConsistency", "SignHead", "RotateKey"]) {
      const numbered = answers[method];
      const original = binding[method];
      if (!original) throw new Error(`the mock has no VlogBinding.${method}`);
      binding[method] = async (db, r) => {
        const key = `${method}:${r.log}`;
        const failure = failures.get(key);
        const gate = gates.get(key);
        const call = (calls.get(key) ?? 0) + 1;
        calls.set(key, call);
        let answer: unknown;
        if (failure === undefined) answer = numbered ? numbered(r.log, call) : await original(db, r);
        if (gate && !gate.passing) {
          arrived.push(key);
          await gate.wait;
        }
        if (failure !== undefined) throw new Error(failure);
        return answer;
      };
    }
  });
}

const hold = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as GatedWindow).__VLOG_GATE__.hold(k), key);

const pass = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as GatedWindow).__VLOG_GATE__.pass(k), key);

const release = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as GatedWindow).__VLOG_GATE__.release(k), key);

const fail = (page: Page, key: string, message: string | null) =>
  page.evaluate(([k, m]) => (window as unknown as GatedWindow).__VLOG_GATE__.fail(k, m), [key, message] as const);

const expectArrived = (page: Page, key: string) =>
  expect
    .poll(() => page.evaluate(() => (window as unknown as GatedWindow).__VLOG_GATE__.arrived), {
      timeout: LOAD_TIMEOUT,
    })
    .toContain(key);

async function openVlogTab(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator("aside").getByText("vlog-db").click();
  const tab = page.getByRole("tab", { name: "Verifiable logs", exact: true });
  await expect(tab).toBeVisible({ timeout: LOAD_TIMEOUT });
  await gateVlogBinding(page);
  await tab.click();
}

/** Closes the open log's sheet, if any, and opens name's from the table. */
async function openLog(page: Page, name: string): Promise<void> {
  const sheet = page.getByTestId("vlog-sheet");
  if (await sheet.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  }
  await page.getByTestId("vlog-list").getByRole("row", { name, exact: true }).click();
  await expect(sheet.getByRole("heading", { name, exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
}

/** The calls whose answer the sheet shows; text is what the nth answer reads. */
const LATE_ANSWERS = [
  {
    what: "entries",
    method: "Get",
    button: "vlog-get-submit",
    shown: "vlog-entries",
    text: (call: number) => `entry of a, call ${call}`,
  },
  {
    what: "inclusion proof",
    method: "ProveInclusion",
    button: "vlog-inclusion-submit",
    shown: "vlog-inclusion-proof",
    text: (call: number) => `${call} hashes`,
  },
  {
    what: "consistency proof",
    method: "ProveConsistency",
    button: "vlog-consistency-submit",
    shown: "vlog-consistency-proof",
    text: (call: number) => `${call} hashes`,
  },
  {
    what: "signed head",
    method: "SignHead",
    button: "vlog-sign-head",
    shown: "vlog-signed-head",
    text: (call: number) => `Key version ${call}`,
  },
  {
    what: "rotated key",
    method: "RotateKey",
    button: "vlog-rotate-submit",
    shown: "vlog-rotated-key",
    text: (call: number) => `Key version ${call}`,
  },
] as const;

test.describe("An answer for a log that is no longer open", () => {
  test.use({ mockState: vlogState });

  for (const { what, method, button, shown, text } of LATE_ANSWERS) {
    test(`does not show its ${what} under the open log`, async ({ page }) => {
      await openVlogTab(page);
      await hold(page, `${method}:a`);
      await openLog(page, "a");
      await page.getByTestId(button).click();
      await expectArrived(page, `${method}:a`);

      await openLog(page, "b");
      await expect(page.getByTestId("vlog-head-size")).toBeVisible({ timeout: LOAD_TIMEOUT });
      await release(page, `${method}:a`);
      await expect(page.getByTestId(shown).filter({ hasText: /\S/ })).toHaveCount(0);

      // The same call for the open log is still shown.
      await openLog(page, "a");
      await page.getByTestId(button).click();
      await expect(page.getByTestId(shown)).toContainText(text(2), { timeout: LOAD_TIMEOUT });
    });

    test(`does not replace the newer ${what} after the log was opened again`, async ({ page }) => {
      await openVlogTab(page);
      await hold(page, `${method}:a`);
      await openLog(page, "a");
      await page.getByTestId(button).click();
      await expectArrived(page, `${method}:a`);

      await openLog(page, "b");
      await pass(page, `${method}:a`);
      await openLog(page, "a");
      await page.getByTestId(button).click();
      await expect(page.getByTestId(shown)).toContainText(text(2), { timeout: LOAD_TIMEOUT });

      await release(page, `${method}:a`);
      await expect(page.getByTestId(shown)).toContainText(text(2));
      await expect(page.getByTestId(shown)).not.toContainText(text(1));
    });
  }

  test("does not replace the newer head after the log was opened again", async ({ page }) => {
    await openVlogTab(page);
    await hold(page, "Head:a");
    await openLog(page, "a");
    await expectArrived(page, "Head:a");

    await openLog(page, "b");
    await pass(page, "Head:a");
    await openLog(page, "a");
    const size = page.getByTestId("vlog-head-size");
    await expect(size).toHaveText("0", { timeout: LOAD_TIMEOUT });
    await page.getByLabel("Entries to append").fill("one");
    await page.getByTestId("vlog-append-submit").click();
    await expect(size).toHaveText("1", { timeout: LOAD_TIMEOUT });

    await release(page, "Head:a");
    await expect(size).toHaveText("1");
  });

  test("does not mark the head as failed after the log was opened again", async ({ page }) => {
    await openVlogTab(page);
    await fail(page, "Head:a", "permission denied");
    await hold(page, "Head:a");
    await openLog(page, "a");
    await expectArrived(page, "Head:a");

    await openLog(page, "b");
    await fail(page, "Head:a", null);
    await pass(page, "Head:a");
    await openLog(page, "a");
    await expect(page.getByTestId("vlog-head-size")).toHaveText("0", { timeout: LOAD_TIMEOUT });

    await release(page, "Head:a");
    await expect(page.getByTestId("vlog-head-size")).toHaveText("0");
    await expect(page.getByTestId("vlog-head").getByRole("button", { name: "Retry" })).toHaveCount(0);
  });

  test("does not clear the entries typed after the log was opened again", async ({ page }) => {
    await openVlogTab(page);
    await hold(page, "Append:a");
    await openLog(page, "a");
    const text = page.getByLabel("Entries to append");
    await text.fill("first");
    await page.getByTestId("vlog-append-submit").click();
    await expectArrived(page, "Append:a");

    await openLog(page, "b");
    await openLog(page, "a");
    await text.fill("second");
    await release(page, "Append:a");
    await expect(text).toHaveValue("second");
  });

  test("does not mark the open log's head as failed", async ({ page }) => {
    await openVlogTab(page);
    await fail(page, "Head:a", "permission denied");
    await hold(page, "Head:a");
    await hold(page, "Head:b");
    await openLog(page, "a");
    await expectArrived(page, "Head:a");
    await openLog(page, "b");
    await expectArrived(page, "Head:b");

    await release(page, "Head:a");
    const head = page.getByTestId("vlog-head");
    await expect(head).toHaveText("Reading the head…");
    await release(page, "Head:b");
    await expect(page.getByTestId("vlog-head-size")).toHaveText("0");
  });

  test("does not clear the open log's failed head", async ({ page }) => {
    await openVlogTab(page);
    await hold(page, "Append:a");
    await fail(page, "Head:b", "permission denied");
    await openLog(page, "a");
    await page.getByLabel("Entries to append").fill("late");
    await page.getByTestId("vlog-append-submit").click();
    await expectArrived(page, "Append:a");

    await openLog(page, "b");
    const failed = page.getByTestId("vlog-head").getByRole("heading", { name: HEAD_FAILED });
    await expect(failed).toBeVisible({ timeout: LOAD_TIMEOUT });
    await release(page, "Append:a");
    await expect(failed).toBeVisible({ timeout: 1_000 });
  });
});

test.describe("A failed load on the verifiable-logs page", () => {
  test.use({ mockState: vlogState });

  test("of a head shows the failed state, for that log only, and Retry reads it again", async ({ page }) => {
    await openVlogTab(page);
    await openLog(page, "b");
    await expect(page.getByTestId("vlog-head-size")).toBeVisible({ timeout: LOAD_TIMEOUT });

    await fail(page, "Head:a", "permission denied");
    await openLog(page, "a");
    const head = page.getByTestId("vlog-head");
    await expect(head.getByRole("heading", { name: HEAD_FAILED })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(head).not.toContainText("Reading the head");
    await expect(head).not.toContainText("permission denied");
    await expect(page.getByTestId("vlog-head-size")).toHaveCount(0);

    await hold(page, "Head:b");
    await openLog(page, "b");
    await expect(head).toHaveText("Reading the head…");
    await release(page, "Head:b");

    await openLog(page, "a");
    await expect(head.getByRole("heading", { name: HEAD_FAILED })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await fail(page, "Head:a", null);
    await head.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByTestId("vlog-head-size")).toHaveText("0", { timeout: LOAD_TIMEOUT });
    await expect(head.getByRole("heading", { name: HEAD_FAILED })).toHaveCount(0);
  });

  test("of a head after an append marks the older head as old, and Retry reads it again", async ({ page }) => {
    await openVlogTab(page);
    await openLog(page, "a");
    const head = page.getByTestId("vlog-head");
    const size = page.getByTestId("vlog-head-size");
    await expect(size).toHaveText("0", { timeout: LOAD_TIMEOUT });
    await expect(head).not.toContainText(HEAD_OLD);

    await fail(page, "Head:a", "permission denied");
    await page.getByLabel("Entries to append").fill("one");
    await page.getByTestId("vlog-append-submit").click();
    await expect(head).toContainText(HEAD_OLD, { timeout: LOAD_TIMEOUT });
    await expect(size).toHaveText("0");

    // The mark stays while the head is read again.
    await fail(page, "Head:a", null);
    await hold(page, "Head:a");
    await head.getByRole("button", { name: "Retry" }).click();
    await expectArrived(page, "Head:a");
    await expect(head).toContainText(HEAD_OLD);
    await release(page, "Head:a");
    await expect(size).toHaveText("1", { timeout: LOAD_TIMEOUT });
    await expect(head).not.toContainText(HEAD_OLD);
    await expect(head.getByRole("button", { name: "Retry" })).toHaveCount(0);
  });

  test("of a list refresh marks the older list as old, and Retry lists the logs again", async ({ page }) => {
    await openVlogTab(page);
    const row = page.getByTestId("vlog-list").getByRole("row", { name: "a", exact: true });
    await expect(row).toBeVisible({ timeout: LOAD_TIMEOUT });
    const old = page.getByTestId("vlog-list-old");
    await expect(old).toHaveCount(0);

    await injectError(page, "VlogBinding.List", "permission denied");
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(old).toContainText(LIST_OLD, { timeout: LOAD_TIMEOUT });
    await expect(row).toBeVisible();

    await clearError(page, "VlogBinding.List");
    await old.getByRole("button", { name: "Retry" }).click();
    await expect(old).toHaveCount(0, { timeout: LOAD_TIMEOUT });
    await expect(row).toBeVisible();
  });

  test.describe("of the list", () => {
    test.use({ mockState: { ...vlogState, errors: { "VlogBinding.List": "permission denied" } } });

    test("shows the failed state and not No logs, and Retry lists them", async ({ page }) => {
      await openVlogTab(page);
      const list = page.getByTestId("vlog-list");
      await expect(list.getByRole("heading", { name: LIST_FAILED })).toBeVisible({ timeout: LOAD_TIMEOUT });
      await expect(list).not.toContainText("No logs");
      await expect(list).not.toContainText("permission denied");

      await clearError(page, "VlogBinding.List");
      await list.getByRole("button", { name: "Retry" }).click();
      await expect(list.getByRole("row", { name: "a", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
      await expect(list.getByRole("heading", { name: LIST_FAILED })).toHaveCount(0);
    });
  });
});

test.describe("The Expire control", () => {
  test.use({ mockState: vlogState });

  test("says which logs it works on", async ({ page }) => {
    await openVlogTab(page);
    await openLog(page, "a");
    await expect(page.getByRole("region", { name: "Expire bodies" })).toContainText(
      "Only for logs created with Allow expiring bodies",
    );
    await expect(page.getByTestId("vlog-expire-submit")).toBeEnabled();
  });
});
