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
 * Web-mode e2e: a series value, timestamp, tag or query limit is sent
 * exactly as typed or refused, never changed on the way. The REST API is
 * mocked via page.route(), which records every write and rich query.
 */

import type { Locator, Page, Route } from "@playwright/test";
import { webTest as test, expect, type WebMockState } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;
const METRIC = "cpu.usage";

const webState: WebMockState = {
  sealStatus: {
    sealed: false,
    initialized: true,
    strategy: "none",
    hardware_backed: false,
    initialized_at: "2026-01-01T00:00:00Z",
  },
  databases: [{ name: "default", backend: "pebble", status: "open" }],
};

interface Captured {
  /** Raw POST /ts/write bodies. */
  writes: string[];
  /** Raw POST /ts/query-rich bodies. */
  richQueries: string[];
}

async function openTimeSeries(page: Page): Promise<Captured> {
  const captured: Captured = { writes: [], richQueries: [] };
  const json = (route: Route, body: unknown): Promise<void> =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  // The database workspace opens on the KV explorer before the Time Series tab.
  await page.route("**/kv/scan**", (route) => json(route, { kvs: [], more: false }));
  await page.route("**/kv/revision**", (route) => json(route, { revision: 1 }));
  await page.route("**/ts/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/ts/metrics")) return json(route, { metrics: [METRIC] });
    if (path.endsWith("/retention")) return json(route, {});
    if (path.endsWith("/ts/write")) {
      captured.writes.push(route.request().postData() ?? "");
      return json(route, { status: "ok" });
    }
    if (path.endsWith("/ts/query-rich")) captured.richQueries.push(route.request().postData() ?? "");
    return json(route, { points: [] });
  });

  await page.goto("/");
  await page.locator("aside").getByText("default").click();
  await expect(page.locator(".breadcrumbs").getByText("default", { exact: false })).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
  await page.getByRole("tab", { name: "Time series", exact: true }).click();
  return captured;
}

interface Point {
  metric?: string;
  value?: string;
  timestamp?: string;
  tags?: string;
}

const input = (sheet: Locator, placeholder: string): Locator => sheet.locator(`input[placeholder='${placeholder}']`);
const VALUE = "42.5";
const TIMESTAMP = "Leave empty for now";
const TAGS = "host=node1,region=us-east";

/** Fills the write sheet's single mode and submits it. */
async function write(page: Page, point: Point): Promise<Locator> {
  await page.getByRole("button", { name: "Write", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Write data point" });
  await expect(sheet).toBeVisible();
  await input(sheet, METRIC).fill(point.metric ?? METRIC);
  await input(sheet, VALUE).fill(point.value ?? "1");
  await input(sheet, TIMESTAMP).fill(point.timestamp ?? "");
  await input(sheet, TAGS).fill(point.tags ?? "");
  await sheet.getByRole("button", { name: "Write" }).click();
  return sheet;
}

/** Selects the listed metric, which shows its query sections. */
async function openRichQuery(page: Page): Promise<void> {
  await page.getByTestId("ts-metrics").getByText(METRIC, { exact: true }).click();
  await expect(page.getByTestId("ts-rich-card")).toBeVisible({ timeout: LOAD_TIMEOUT });
}

test.describe("Time series strict input (web mode)", () => {
  test.use({ webMockState: webState });

  const refused: { name: string; point: Point; message: string }[] = [
    { name: "value 12oops", point: { value: "12oops" }, message: "Value must be a valid number." },
    { name: "value 1e309", point: { value: "1e309" }, message: "Value must be a valid number." },
    { name: "timestamp 12oops", point: { timestamp: "12oops" }, message: "Timestamp must be Unix nanoseconds." },
    { name: "timestamp 2026-01-01", point: { timestamp: "2026-01-01" }, message: "Timestamp must be Unix nanoseconds." },
    { name: "timestamp abc", point: { timestamp: "abc" }, message: "Timestamp must be Unix nanoseconds." },
    { name: "timestamp -1", point: { timestamp: "-1" }, message: "Timestamp must be Unix nanoseconds." },
    { name: "timestamp past int64", point: { timestamp: "9223372036854775808" }, message: "Timestamp is out of range." },
    {
      name: "timestamp the wire would round",
      point: { timestamp: "1700000000000000001" },
      message: "Timestamp 1700000000000000001 cannot be represented exactly (nearest is 1700000000000000000).",
    },
    { name: "tag without =", point: { tags: "host=a,region" }, message: 'Tag "region" must be key=value.' },
    { name: "a repeated tag key", point: { tags: "host=a,host=b" }, message: 'Tag key "host" is repeated.' },
  ];
  for (const { name, point, message } of refused) {
    test(`refuses ${name} and keeps the form`, async ({ page }) => {
      const captured = await openTimeSeries(page);
      const sheet = await write(page, point);

      await expect(page.getByText(message)).toBeVisible({ timeout: LOAD_TIMEOUT });
      expect(captured.writes).toEqual([]);
      await expect(input(sheet, METRIC)).toHaveValue(METRIC);
      await expect(input(sheet, VALUE)).toHaveValue(point.value ?? "1");
      await expect(input(sheet, TIMESTAMP)).toHaveValue(point.timestamp ?? "");
      await expect(input(sheet, TAGS)).toHaveValue(point.tags ?? "");
    });
  }

  test("sends a valid point exactly as typed", async ({ page }) => {
    const captured = await openTimeSeries(page);
    await write(page, { value: "42.5", timestamp: "1700000000000000000", tags: "host=a,region=eu" });
    await expect(page.getByText(`Data point written for "${METRIC}"`)).toBeVisible({ timeout: LOAD_TIMEOUT });

    expect(captured.writes).toHaveLength(1);
    expect(captured.writes[0]).toContain('"timestamp":1700000000000000000');
    expect(JSON.parse(captured.writes[0] ?? "")).toEqual({
      metric: METRIC,
      value: 42.5,
      timestamp: 1700000000000000000,
      tags: { host: "a", region: "eu" },
    });
  });

  test("an empty timestamp still means now", async ({ page }) => {
    const captured = await openTimeSeries(page);
    const before = Date.now();
    await write(page, {});
    await expect(page.getByText(`Data point written for "${METRIC}"`)).toBeVisible({ timeout: LOAD_TIMEOUT });

    expect(captured.writes).toHaveLength(1);
    const sentMs = (JSON.parse(captured.writes[0] ?? "") as { timestamp: number }).timestamp / 1_000_000;
    // One millisecond of slack: the nanosecond count is rounded to a double.
    expect(sentMs).toBeGreaterThanOrEqual(before - 1);
    expect(sentMs).toBeLessThanOrEqual(Date.now() + 1);
  });

  test("sends the metric without its outer spaces", async ({ page }) => {
    const captured = await openTimeSeries(page);
    await write(page, { metric: " m " });
    await expect(page.getByText('Data point written for "m"')).toBeVisible({ timeout: LOAD_TIMEOUT });

    expect(captured.writes).toHaveLength(1);
    expect(JSON.parse(captured.writes[0] ?? "")).toMatchObject({ metric: "m" });
  });

  const refusedQueries = [
    { field: "ts-rich-tags", raw: "region", message: 'Tag "region" must be key=value.' },
    { field: "ts-rich-limit", raw: "12oops", message: "Limit must be a non-negative integer." },
  ];
  for (const { field, raw, message } of refusedQueries) {
    test(`a rich query refuses ${raw} in ${field}`, async ({ page }) => {
      const captured = await openTimeSeries(page);
      await openRichQuery(page);
      await page.getByTestId(field).fill(raw);
      await page.getByTestId("ts-rich-run").click();

      await expect(page.getByText(message)).toBeVisible({ timeout: LOAD_TIMEOUT });
      expect(captured.richQueries).toEqual([]);
    });
  }

  test("a rich query sends the typed tags and limit", async ({ page }) => {
    const captured = await openTimeSeries(page);
    await openRichQuery(page);
    await page.getByTestId("ts-rich-tags").fill("host=a");
    await page.getByTestId("ts-rich-limit").fill("5");
    await page.getByTestId("ts-rich-run").click();

    await expect(page.getByTestId("ts-rich-result")).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(captured.richQueries).toHaveLength(1);
    expect(JSON.parse(captured.richQueries[0] ?? "")).toMatchObject({ limit: 5, tags: { host: "a" } });
  });
});
