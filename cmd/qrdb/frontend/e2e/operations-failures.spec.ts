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
 * The Audit log and Backups pages over the web (REST) transport: a failed read
 * shows as a failure and never as an empty list, an answer lands only where it
 * was asked for, and the forms offer only what the server takes.
 */

import type { Locator, Page, Route } from "@playwright/test";
import { webTest as test, expect } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;
const NO_EVENTS = "No audit events match these filters.";
const NO_BACKUPS = "No backups yet.";

function json(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

/** A promise a test opens by hand, to keep an answer in flight. */
function gate(): { opened: Promise<void>; open: () => void } {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

async function openPage(page: Page, nav: string, testid: string): Promise<void> {
  await page.goto("/");
  await page.locator("aside").getByText(nav, { exact: true }).click();
  await expect(page.getByTestId(testid)).toBeVisible({ timeout: LOAD_TIMEOUT });
}

async function openAudit(page: Page): Promise<void> {
  await openPage(page, "Audit Log", "audit-page");
}

async function openBackups(page: Page): Promise<void> {
  await openPage(page, "Backups", "backups-page");
}

async function setSheet(page: Page, sheet: string): Promise<void> {
  await page.evaluate((s) => {
    const [path] = window.location.hash.split("?");
    window.location.hash = `${path}?sheet=${s}`;
  }, sheet);
}

function auditEvent(actor: string, second: number): Record<string, unknown> {
  return {
    timestamp: `2026-12-01T00:00:0${second}Z`,
    actor,
    action: "create",
    resource: `key-${second}`,
    outcome: "success",
  };
}

function backup(id: string, size = 2048): Record<string, unknown> {
  return {
    id,
    timestamp: "2026-12-01T00:00:00Z",
    size,
    shard_count: 3,
    status: "completed",
    checksum: `sum-${id}`,
    destination: `/var/backups/${id}`,
    compression: "zstd",
    encryption: "aes256",
    metadata: {},
    duration_ms: 1200,
    error_message: "",
  };
}

/** The server's answer to a verification that passed for this checksum. */
function verified(checksum: string): Record<string, unknown> {
  return { valid: true, checksum_match: true, expected_checksum: checksum, actual_checksum: checksum, errors: [] };
}

/** Answers the list with these backups and each backup's own read; counts the own reads. */
async function routeBackups(page: Page, backups: Record<string, unknown>[]): Promise<{ gets: string[] }> {
  const seen = { gets: [] as string[] };
  await page.route("**/v1/backups/list**", (route) => json(route, { backups }));
  for (const b of backups) {
    await page.route(`**/v1/backups/${String(b.id)}`, (route) => {
      seen.gets.push(String(b.id));
      return json(route, b);
    });
  }
  return seen;
}

test.describe("Audit log page (web/REST transport)", () => {
  /** The alert in the page's content: a toast is outside main. */
  const pageAlert = (page: Page): Locator => page.locator("main").getByRole("alert");

  test("a refresh that fails shows the server's message in place of the list, and a working one clears it", async ({
    page,
  }) => {
    let failing = false;
    let held: Promise<void> | null = null;
    await page.route("**/v1/audit/events**", async (route) => {
      if (held !== null) await held;
      return failing
        ? json(route, { error: "audit store unreadable" }, 500)
        : json(route, { events: [auditEvent("alice", 1)], total: 1 });
    });
    await openAudit(page);
    const table = page.getByTestId("audit-table");
    await expect(table.getByText("alice")).toBeVisible({ timeout: LOAD_TIMEOUT });

    failing = true;
    await page.getByTestId("audit-refresh").click();
    await expect(pageAlert(page)).toContainText("audit store unreadable", { timeout: LOAD_TIMEOUT });
    await expect(page.getByText(NO_EVENTS)).toHaveCount(0);
    // One report of the failure, not an alert and a toast.
    await expect(page.locator(".toast").getByText("audit store unreadable")).toHaveCount(0);

    // The alert stays while the retry is in flight, and goes when it works.
    failing = false;
    const retry = gate();
    held = retry.opened;
    const asked = page.waitForRequest("**/v1/audit/events**");
    await page.getByTestId("audit-refresh").click();
    await asked;
    await expect(pageAlert(page)).toContainText("audit store unreadable");
    await expect(page.getByText(NO_EVENTS)).toHaveCount(0);
    retry.open();
    await expect(table.getByText("alice")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(pageAlert(page)).toHaveCount(0);
  });

  test("the list is not called empty before its first answer", async ({ page }) => {
    const first = gate();
    await page.route("**/v1/audit/events**", async (route) => {
      // The page's own query, not the connect-time probe of the same route.
      if (route.request().url().includes("limit=100")) await first.opened;
      return json(route, { events: [], total: 0 });
    });
    const asked = page.waitForRequest((r) => r.url().includes("/v1/audit/events") && r.url().includes("limit=100"));
    await openAudit(page);
    await asked;
    await expect(page.getByTestId("audit-table")).toBeVisible();
    await expect(page.getByText(NO_EVENTS)).toHaveCount(0);
    first.open();
    await expect(page.getByText(NO_EVENTS)).toBeVisible({ timeout: LOAD_TIMEOUT });
  });

  test("load more asks with the filter the list was asked with, not an edited one", async ({ page }) => {
    const asked: URLSearchParams[] = [];
    await page.route("**/v1/audit/events**", (route) => {
      const params = new URL(route.request().url()).searchParams;
      asked.push(params);
      return params.has("cursor")
        ? json(route, { events: [auditEvent("alice", 2)], total: 1 })
        : json(route, { events: [auditEvent("alice", 1)], total: 2, next: "cursor-2" });
    });
    await openAudit(page);
    await page.getByTestId("audit-filter-actor").fill("alice");
    await page.getByTestId("audit-apply").click();
    await expect.poll(() => asked.at(-1)?.get("actor"), { timeout: LOAD_TIMEOUT }).toBe("alice");
    // The query is out, so the button is busy until its answer landed. A busy
    // button is not disabled and drops a click: aria-busy is what says so.
    await expect(page.getByTestId("audit-load-more")).not.toHaveAttribute("aria-busy");

    await page.getByTestId("audit-filter-actor").fill("bob");
    await page.getByTestId("audit-load-more").click();
    await expect.poll(() => asked.at(-1)?.get("cursor"), { timeout: LOAD_TIMEOUT }).toBe("cursor-2");
    expect(asked.at(-1)?.get("actor")).toBe("alice");
    await expect(page.getByTestId("audit-table-row")).toHaveCount(2);
  });
});

test.describe("Backups page (web/REST transport)", () => {
  test("a failed list shows the error and does not say there are no backups", async ({ page }) => {
    let failing = true;
    await page.route("**/v1/backups/list**", (route) =>
      failing ? json(route, { error: "backup catalog unreadable" }, 500) : json(route, { backups: [] }),
    );
    await openBackups(page);
    await expect(page.getByTestId("backups-error")).toContainText("backup catalog unreadable", { timeout: LOAD_TIMEOUT });
    await expect(page.getByText(NO_BACKUPS)).toHaveCount(0);

    failing = false;
    await page.getByTestId("backups-refresh").click();
    await expect(page.getByText(NO_BACKUPS)).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("backups-error")).toHaveCount(0);
  });

  test("the create sheet offers the compressions the server takes and sends the chosen one", async ({ page }) => {
    let sent: unknown = null;
    await page.route("**/v1/backups", (route) => {
      sent = route.request().postDataJSON();
      return json(route, backup("b-new"));
    });
    await openBackups(page);
    await page.getByTestId("backups-create").click();
    const sheet = page.getByTestId("backup-create-sheet");
    const compression = sheet.getByLabel("Compression");
    await expect(compression.locator("option")).toHaveText(["None", "zstd", "snappy"]);

    await sheet.getByLabel("Destination").fill("/var/backups/b-new");
    await compression.selectOption("snappy");
    await sheet.getByTestId("backup-create-submit").click();
    await expect.poll(() => sent, { timeout: LOAD_TIMEOUT }).toMatchObject({ compression: "snappy" });
  });

  test("the create sheet promises neither compression nor encryption", async ({ page }) => {
    await openBackups(page);
    await page.getByTestId("backups-create").click();
    const sheet = page.getByTestId("backup-create-sheet");
    await expect(sheet.getByText("Writes every shard to the destination.", { exact: true })).toBeVisible();
    await expect(sheet).not.toContainText("compressed and encrypted");
  });

  test("a verify answer that arrives after another backup is opened does not show on it", async ({ page }) => {
    await routeBackups(page, [backup("b-a"), backup("b-b")]);
    const answer = gate();
    await page.route("**/v1/backups/b-a/verify", async (route) => {
      await answer.opened;
      return json(route, verified("sum-b-a"));
    });
    await openBackups(page);
    await page.getByTestId("backups-table-row").filter({ hasText: "b-a" }).click();
    const asked = page.waitForRequest("**/v1/backups/b-a/verify");
    await page.getByTestId("backup-verify").click();
    await asked;

    await setSheet(page, "backup-b-b");
    const detail = page.getByTestId("backup-detail");
    await expect(detail).toContainText("sum-b-b", { timeout: LOAD_TIMEOUT });
    answer.open();
    // The toast names the backup that was verified: the answer has landed.
    await expect(page.getByText("Backup b-a verified")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(detail).toContainText("sum-b-b");
    await expect(page.getByTestId("backup-verify-result")).toHaveCount(0);
  });

  test("a verify answer that arrives after the same backup's sheet was opened again does not show", async ({ page }) => {
    await routeBackups(page, [backup("b-a")]);
    const answer = gate();
    await page.route("**/v1/backups/b-a/verify", async (route) => {
      await answer.opened;
      return json(route, verified("sum-b-a"));
    });
    await openBackups(page);
    await page.getByTestId("backups-table-row").filter({ hasText: "b-a" }).click();
    const asked = page.waitForRequest("**/v1/backups/b-a/verify");
    await page.getByTestId("backup-verify").click();
    await asked;

    const detail = page.getByTestId("backup-detail");
    await page.keyboard.press("Escape");
    await expect(detail).toHaveCount(0);
    await setSheet(page, "backup-b-a");
    await expect(detail).toContainText("sum-b-a", { timeout: LOAD_TIMEOUT });
    answer.open();
    await expect(page.getByText("Backup b-a verified")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("backup-verify-result")).toHaveCount(0);
  });

  test("a refresh of the list keeps the open backup's verify result and does not read it again", async ({ page }) => {
    const backups = [backup("b-a")];
    const seen = await routeBackups(page, backups);
    await page.route("**/v1/backups/b-a/verify", (route) => json(route, verified("sum-b-a")));
    await openBackups(page);
    await page.getByTestId("backups-table-row").filter({ hasText: "b-a" }).click();
    await page.getByTestId("backup-verify").click();
    const result = page.getByTestId("backup-verify-result");
    await expect(result).toContainText("Checksum verified.", { timeout: LOAD_TIMEOUT });

    // A new row says that this page's refresh landed: Home reads the list too, so a count does not.
    backups.push(backup("b-new"));
    // The open sheet covers the button, so the click is dispatched to it.
    await page.getByTestId("backups-refresh").dispatchEvent("click");
    await expect(page.getByTestId("backups-table-row").filter({ hasText: "b-new" })).toHaveCount(1, { timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("backups-refresh")).not.toHaveAttribute("aria-busy");
    await expect(result).toContainText("Checksum verified.");
    expect(seen.gets).toEqual(["b-a"]);
  });

  /** Opens b-a's sheet and verifies it; the test then changes what the server answers. */
  async function openVerified(page: Page): Promise<{ now: Record<string, unknown> | null; refresh: () => Promise<void> }> {
    const server: { now: Record<string, unknown> | null } = { now: backup("b-a") };
    await page.route("**/v1/backups/list**", (route) => json(route, { backups: server.now === null ? [] : [server.now] }));
    await page.route("**/v1/backups/b-a", (route) =>
      server.now === null ? json(route, { error: "backup not found" }, 404) : json(route, server.now),
    );
    await page.route("**/v1/backups/b-a/verify", (route) => json(route, verified(String(server.now?.["checksum"]))));
    await openBackups(page);
    await page.getByTestId("backups-table-row").filter({ hasText: "b-a" }).click();
    await page.getByTestId("backup-verify").click();
    await expect(page.getByTestId("backup-verify-result")).toContainText("Checksum verified.", { timeout: LOAD_TIMEOUT });
    // The open sheet covers the button, so the click is dispatched to it.
    const refresh = (): Promise<void> => page.getByTestId("backups-refresh").dispatchEvent("click");
    return Object.assign(server, { refresh });
  }

  test("a refresh that finds another checksum shows it and drops the verification", async ({ page }) => {
    const server = await openVerified(page);
    server.now = { ...backup("b-a"), checksum: "sum-rewritten" };
    await server.refresh();
    await expect(page.getByTestId("backup-detail")).toContainText("sum-rewritten", { timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("backup-verify-result")).toHaveCount(0);

    // Verify checks the backup as it is now.
    await page.getByTestId("backup-verify").click();
    await expect(page.getByTestId("backup-verify-result")).toContainText("Checksum verified.", { timeout: LOAD_TIMEOUT });
  });

  test("a first read older than a refreshed list does not fill the sheet", async ({ page }) => {
    const replaced = { ...backup("b-a"), checksum: "sum-replaced" };
    const first = gate();
    let gets = 0;
    // Set by the test, not by a count of requests: the connect-time probe and Home read the list too.
    let listed: Record<string, unknown>[] = [];
    await page.route("**/v1/backups/list**", (route) => json(route, { backups: listed }));
    await page.route("**/v1/backups/b-a", async (route) => {
      gets += 1;
      if (gets > 1) return json(route, replaced);
      await first.opened;
      return json(route, backup("b-a"));
    });
    await openBackups(page);
    await expect(page.getByText(NO_BACKUPS)).toBeVisible({ timeout: LOAD_TIMEOUT });
    const asked = page.waitForRequest("**/v1/backups/b-a");
    await setSheet(page, "backup-b-a");
    await asked;
    listed = [replaced];
    // The open sheet covers the button, so the click is dispatched to it.
    await page.getByTestId("backups-refresh").dispatchEvent("click");
    await expect(page.getByTestId("backups-table-row").filter({ hasText: "b-a" })).toHaveCount(1, { timeout: LOAD_TIMEOUT });
    first.open();
    await expect(page.getByTestId("backup-detail")).toContainText("sum-replaced", { timeout: LOAD_TIMEOUT });
    expect(gets).toBe(2);
  });

  test("a verification of a backup replaced under its id is not told as one of the shown checksum", async ({ page }) => {
    const server: { now: Record<string, unknown> } = { now: backup("b-a") };
    const reread = gate();
    let gets = 0;
    await page.route("**/v1/backups/list**", (route) => json(route, { backups: [backup("b-a")] }));
    await page.route("**/v1/backups/b-a", async (route) => {
      gets += 1;
      if (gets > 1) await reread.opened;
      return json(route, server.now);
    });
    await page.route("**/v1/backups/b-a/verify", (route) => json(route, verified("sum-replaced")));
    await openBackups(page);
    await page.getByTestId("backups-table-row").filter({ hasText: "b-a" }).click();
    const detail = page.getByTestId("backup-detail");
    await expect(detail).toContainText("sum-b-a", { timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("backup-detail-loading")).toHaveCount(0);

    server.now = { ...backup("b-a"), checksum: "sum-replaced" };
    await page.getByTestId("backup-verify").click();
    const result = page.getByTestId("backup-verify-result");
    await expect(result).toContainText("This checksum was not verified", { timeout: LOAD_TIMEOUT });
    await expect(result).toContainText("sum-replaced");
    await expect(result).not.toContainText("Checksum verified.");

    // The backup is read again: the checksum the server checked is the shown one.
    reread.open();
    await expect(detail).toContainText("sum-replaced", { timeout: LOAD_TIMEOUT });
    await expect(result).toContainText("Checksum verified.");
    expect(gets).toBe(2);
  });

  test("a refresh that no longer lists the open backup shows no details and no verification", async ({ page }) => {
    const server = await openVerified(page);
    server.now = null;
    await server.refresh();
    await expect(page.getByTestId("backup-detail-error")).toContainText("backup not found", { timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("backup-detail")).toHaveCount(0);
    await expect(page.getByTestId("backup-verify-result")).toHaveCount(0);
  });

  test("a refresh that finds another status shows it and keeps the verification", async ({ page }) => {
    const server = await openVerified(page);
    server.now = { ...backup("b-a"), status: "archived" };
    await server.refresh();
    await expect(page.getByTestId("backup-detail")).toContainText("archived", { timeout: LOAD_TIMEOUT });
    await expect(page.getByTestId("backup-verify-result")).toContainText("Checksum verified.");
  });

  test("sorting by size compares the sizes, not their text", async ({ page }) => {
    await routeBackups(page, [backup("b-big", 1024 * 1024), backup("b-small", 900 * 1024)]);
    await openBackups(page);
    const rows = page.getByTestId("backups-table-row");
    await expect(rows).toHaveCount(2, { timeout: LOAD_TIMEOUT });
    await page.getByTestId("backups-table").getByRole("button", { name: "Size" }).click();

    await expect(rows.nth(0)).toContainText("b-small");
    await expect(rows.nth(0).locator("td")).toHaveText(["b-small", "2026-12-01T00:00:00Z", "3", "900.0 KB", "completed"]);
    await expect(rows.nth(1).locator("td").nth(3)).toHaveText("1.0 MB");
  });

  test("the filter finds a backup by the size it shows", async ({ page }) => {
    await routeBackups(page, [backup("b-big", 1024 * 1024), backup("b-small", 900 * 1024)]);
    await openBackups(page);
    const rows = page.getByTestId("backups-table-row");
    await expect(rows).toHaveCount(2, { timeout: LOAD_TIMEOUT });

    await page.getByTestId("backups-table-filter").fill("900.0 kb");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("b-small");
    // The raw byte count is on no row, so it finds none.
    await page.getByTestId("backups-table-filter").fill(String(900 * 1024));
    await expect(rows).toHaveCount(0);
  });
});
