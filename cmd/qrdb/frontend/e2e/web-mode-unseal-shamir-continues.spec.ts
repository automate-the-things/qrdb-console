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
 * Web mode: the unseal screen continues by itself once the share holders
 * have met the quorum somewhere else. A sealed server names no strategy, so
 * the screen offers the passphrase and the share-holder instructions both.
 */

import { webTest as test, expect, defaultWebMockState } from "./fixtures/web-mode-mock.ts";
import type { WebMockState } from "./fixtures/web-mode-mock.ts";
import type { Page, Route } from "@playwright/test";

const LOAD_TIMEOUT = 10_000;
const POLL_MS = 5000;
const STATUS = "**/v1/barrier/status";

function answer(route: Route, status: number, body: unknown): Promise<void> {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

const sealedAnswer = (route: Route): Promise<void> => answer(route, 200, { sealed: true, initialized: true });
const unsealedAnswer = (route: Route): Promise<void> =>
  answer(route, 200, { sealed: false, initialized: true, strategy: "shamir" });

/** The status reads the page made, and how the next ones are answered. */
interface StatusReads {
  count: number;
  reply: (route: Route) => Promise<void>;
}

/** Counts the status reads and opens the page on its unseal screen. */
async function openSealed(page: Page): Promise<StatusReads> {
  const reads: StatusReads = { count: 0, reply: sealedAnswer };
  await page.route(STATUS, async (route) => {
    reads.count += 1;
    await reads.reply(route);
  });
  await page.clock.install();
  await page.goto("/");
  await expect(page.getByText("QRDB is Sealed")).toBeVisible({ timeout: LOAD_TIMEOUT });
  return reads;
}

/** Lets one poll interval pass and waits for the read it makes. */
async function nextPoll(page: Page, reads: StatusReads): Promise<void> {
  const before = reads.count;
  await page.clock.runFor(POLL_MS);
  await expect.poll(() => reads.count, { timeout: LOAD_TIMEOUT }).toBe(before + 1);
}

test.use({
  webMockState: {
    ...defaultWebMockState,
    // All a real server returns while sealed: no strategy, no share counts.
    sealStatus: { sealed: true, initialized: true } as WebMockState["sealStatus"],
  },
});

test("the app loads by itself after the quorum is met", async ({ page }) => {
  const reads = await openSealed(page);
  await expect(page.locator("#unseal-share")).toBeVisible();
  await expect(page.getByText("This page continues once the quorum is met.")).toBeVisible();

  reads.reply = unsealedAnswer;
  await page.clock.runFor(POLL_MS);

  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
});

test("the screen stays and keeps polling while sealed and after a failed read", async ({ page }) => {
  const reads = await openSealed(page);
  const passphrase = page.locator("#unseal-share");
  await passphrase.fill("half typed");

  await nextPoll(page, reads);
  reads.reply = (route) => answer(route, 500, { error: "try again" });
  await nextPoll(page, reads);
  reads.reply = sealedAnswer;
  await nextPoll(page, reads);

  await expect(page.getByText("QRDB is Sealed")).toBeVisible();
  // The same field, never remounted: it keeps its text and the focus.
  await expect(passphrase).toHaveValue("half typed");
  await expect(passphrase).toBeFocused();
});

for (const status of [401, 403]) {
  test(`a poll a saved external server refuses with ${status} leaves the screen and its passphrase alone`, async ({ page }) => {
    const external = "https://second-server.test:9443";
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    let reads = 0;
    let refuseNext = false;
    await page.route(`${external}/**`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (!route.request().url().endsWith("/v1/barrier/status")) return route.fulfill({ headers, json: { status: "ok" } });
      reads += 1;
      const refuse = refuseNext;
      refuseNext = false;
      return refuse
        ? route.fulfill({ status, headers, json: { error: "refused" } })
        : route.fulfill({ headers, json: { sealed: true, initialized: true } });
    });
    await page.addInitScript((address) => {
      const profile = { id: "second", name: "Second", type: "external", external: { transport: "rest", address } };
      localStorage.setItem("qrdb:profiles:v1", JSON.stringify([profile]));
      localStorage.setItem("qrdb:active-profile:v1", "second");
    }, external);
    await page.clock.install();
    await page.goto("/");
    const passphrase = page.locator("#unseal-share");
    await passphrase.fill("half typed", { timeout: LOAD_TIMEOUT });
    let starts = 0;
    page.on("console", (m) => {
      if (m.text() === "[App] initialize: loading") starts += 1;
    });

    // Refused, then sealed again, twice over.
    for (const refuse of [true, false, true, false]) {
      const before = reads;
      refuseNext = refuse;
      await page.clock.runFor(POLL_MS);
      await expect.poll(() => reads, { timeout: LOAD_TIMEOUT }).toBeGreaterThan(before);
    }

    await expect(passphrase).toHaveValue("half typed");
    await expect(passphrase).toBeFocused();
    expect(starts).toBe(0);
  });
}

test("a cluster hold found by a poll opens the cluster unseal", async ({ page }) => {
  const reads = await openSealed(page);
  reads.reply = (route) => answer(route, 503, { error: "barrier sealed", code: "SEALED" });
  await page.clock.runFor(POLL_MS);
  await expect(page.getByTestId("app-cluster-held")).toBeVisible({ timeout: LOAD_TIMEOUT });
});

test("no poll runs while a passphrase is being submitted", async ({ page }) => {
  const reads = await openSealed(page);
  const held: Route[] = [];
  await page.route("**/v1/barrier/unseal", (route) => {
    held.push(route);
  });
  await nextPoll(page, reads);

  await page.locator("#unseal-share").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Unseal", exact: true }).click();
  await expect.poll(() => held.length, { timeout: LOAD_TIMEOUT }).toBe(1);
  const before = reads.count;
  await page.clock.runFor(2 * POLL_MS);
  await expect(page.getByRole("button", { name: "Check again" })).toBeDisabled();
  expect(reads.count).toBe(before);

  // A refused passphrase leaves the screen, and polling resumes.
  await held[0]?.fulfill({ status: 403, contentType: "application/json", body: '{"error":"decryption failed"}' });
  await expect(page.getByText("Incorrect passphrase. Please try again.")).toBeVisible({ timeout: LOAD_TIMEOUT });
  await nextPoll(page, reads);
});

test("a poll answered after Check again does not start the app twice", async ({ page }) => {
  const reads = await openSealed(page);
  let starts = 0;
  // The start-up message: Home reads /health itself, so requests do not tell.
  page.on("console", (m) => {
    if (m.text() === "[App] initialize: loading") starts += 1;
  });
  const late: Route[] = [];
  reads.reply = (route) => {
    late.push(route);
    return Promise.resolve();
  };
  await nextPoll(page, reads);

  reads.reply = unsealedAnswer;
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
  expect(starts).toBe(1);

  const pending = late[0];
  if (pending === undefined) throw new Error("the poll made no read");
  const answered = page.waitForEvent("requestfinished", (r) => r === pending.request());
  await unsealedAnswer(pending);
  await answered;
  await page.clock.runFor(100);
  await expect(page.locator(".breadcrumbs").getByText("Home")).toBeVisible();
  expect(starts).toBe(1);
});
