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
 * Web-mode e2e: the Time series page says when its list is cut or failed to
 * load, keeps a preset range at the present, and opens the point that was
 * chosen. The REST API is mocked via page.route() with the server's answers.
 */

import type { Locator, Page, Route } from "@playwright/test";
import { webTest as test, expect, type WebMockState } from "./fixtures/web-mode-mock.ts";

const LOAD_TIMEOUT = 15_000;
const HOUR_NS = 3_600_000_000_000;
const MINUTE_NS = 60_000_000_000;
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

interface RawPoint {
  metric: string;
  value: number;
  timestamp: number;
  tags?: Record<string, string>;
}

/** What the mocked server answers, and what it was asked. */
interface Server {
  metrics: string[];
  points: RawPoint[];
  failMetrics: boolean;
  failPoints: boolean;
  failAggregate: boolean;
  metricRequests: URLSearchParams[];
  queries: { start: number; end: number }[];
  aggregates: URLSearchParams[];
}

async function openTimeSeries(page: Page, overrides: Partial<Server> = {}): Promise<Server> {
  const server: Server = {
    metrics: [METRIC],
    points: [],
    failMetrics: false,
    failPoints: false,
    failAggregate: false,
    metricRequests: [],
    queries: [],
    aggregates: [],
    ...overrides,
  };
  const answer = (route: Route, body: unknown, status = 200): Promise<void> =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  // The database workspace opens on the KV explorer before the Time series tab.
  await page.route("**/kv/scan**", (route) => answer(route, { kvs: [], more: false }));
  await page.route("**/kv/revision**", (route) => answer(route, { revision: 1 }));
  await page.route("**/ts/**", (route) => {
    const url = new URL(route.request().url());
    const q = url.searchParams;
    if (url.pathname.endsWith("/ts/metrics")) {
      server.metricRequests.push(q);
      return server.failMetrics ? answer(route, { error: "metrics store down" }, 500) : answer(route, { metrics: server.metrics });
    }
    if (url.pathname.endsWith("/ts/query")) {
      server.queries.push({ start: Number(q.get("start_ns")), end: Number(q.get("end_ns")) });
      return server.failPoints ? answer(route, { error: "points store down" }, 500) : answer(route, { points: server.points });
    }
    if (url.pathname.endsWith("/ts/aggregate")) {
      server.aggregates.push(q);
      if (server.failAggregate) return answer(route, { error: "aggregate store down" }, 500);
      // Without an interval the server answers one bucket at time 0.
      return answer(route, { results: [{ timestamp: 0, value: 4.5, count: 2 }] });
    }
    return answer(route, {});
  });

  await page.goto("/");
  await page.locator("aside").getByText("default").click();
  await expect(page.locator(".breadcrumbs").getByText("default", { exact: false })).toBeVisible({
    timeout: LOAD_TIMEOUT,
  });
  await page.getByRole("tab", { name: "Time series", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Time series", exact: true })).toBeVisible();
  return server;
}

async function openMetric(page: Page): Promise<void> {
  await page.getByTestId("ts-metrics-row").filter({ hasText: METRIC }).click();
  await expect(page.getByRole("region", { name: "Time range" })).toBeVisible();
}

const refresh = (page: Page): Promise<void> => page.getByRole("button", { name: "Refresh", exact: true }).click();
const range = (page: Page): Locator => page.getByRole("region", { name: "Time range" });
const query = (page: Page): Promise<void> => range(page).getByRole("button", { name: "Query", exact: true }).click();

test.describe("Time series honest view (web mode)", () => {
  test.use({ webMockState: webState });

  test("Refresh moves a preset range to now", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-06-01T12:00:00Z") });
    const server = await openTimeSeries(page);
    await openMetric(page);
    await expect.poll(() => server.queries.length).toBe(1);

    await page.clock.fastForward("02:00");
    await refresh(page);
    await expect.poll(() => server.queries.length).toBe(2);
    const [opened, refreshed] = server.queries;
    expect(refreshed!.end - opened!.end).toBeGreaterThanOrEqual(2 * MINUTE_NS);
    expect(refreshed!.end - refreshed!.start).toBe(HOUR_NS);

    // Another preset moves the same way.
    await range(page).getByRole("button", { name: "6h", exact: true }).click();
    await expect.poll(() => server.queries.length).toBe(3);
    await page.clock.fastForward("02:00");
    await refresh(page);
    await expect.poll(() => server.queries.length).toBe(4);
    expect(server.queries[3]!.end - server.queries[2]!.end).toBeGreaterThanOrEqual(2 * MINUTE_NS);
    expect(server.queries[3]!.end - server.queries[3]!.start).toBe(6 * HOUR_NS);
  });

  test("Refresh keeps a custom range", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-06-01T12:00:00Z") });
    const server = await openTimeSeries(page);
    await openMetric(page);
    await range(page).getByLabel("From").fill("2026-05-01T10:00");
    await range(page).getByLabel("To").fill("2026-05-01T11:00");
    await query(page);
    await expect.poll(() => server.queries.length).toBe(2);

    await page.clock.fastForward("02:00");
    await refresh(page);
    await expect.poll(() => server.queries.length).toBe(3);
    expect(server.queries[2]).toEqual(server.queries[1]);
  });

  const badRanges = [
    { name: "To cleared", from: "2026-05-01T10:00", to: "", message: "Enter both From and To." },
    { name: "From cleared", from: "", to: "2026-05-01T11:00", message: "Enter both From and To." },
    { name: "To before From", from: "2026-05-01T11:00", to: "2026-05-01T10:00", message: "To must not be before From." },
  ];
  for (const { name, from, to, message } of badRanges) {
    test(`Query refuses a range with ${name}`, async ({ page }) => {
      const server = await openTimeSeries(page);
      await openMetric(page);
      await expect.poll(() => server.queries.length).toBe(1);
      await range(page).getByLabel("From").fill(from);
      await range(page).getByLabel("To").fill(to);
      await query(page);
      await expect(page.getByText(message)).toBeVisible();

      // The refused range is not in use: Refresh still asks for the last hour.
      await refresh(page);
      await expect.poll(() => server.queries.length).toBe(2);
      expect(server.queries[1]!.end - server.queries[1]!.start).toBe(HOUR_NS);
    });
  }

  test("points that differ only in their tags show apart and open their own tags", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    const at = (Date.now() - 60_000) * 1_000_000;
    await openTimeSeries(page, {
      points: [
        { metric: METRIC, value: 1, timestamp: at, tags: { path: "/a/b", host: "n1" } },
        { metric: METRIC, value: 2, timestamp: at, tags: { path: "/a/c", host: "n1" } },
        { metric: METRIC, value: 3, timestamp: at },
      ],
    });
    await openMetric(page);
    const rows = page.getByTestId("ts-points-row");
    await expect(rows).toHaveCount(3);

    const sheet = page.getByTestId("ts-point-sheet");
    for (const tag of ["path=/a/b", "path=/a/c"]) {
      await rows.filter({ hasText: tag }).click();
      await expect(sheet.getByText(tag, { exact: true })).toBeVisible();
      await expect(sheet.getByText("host=n1", { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    }

    // The point without tags opens itself, not a tagged neighbour.
    await rows.nth(2).click();
    await expect(sheet.locator("dd").nth(1)).toHaveText("3");
    await expect(sheet.getByText("Tags", { exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("a link without tags still opens the first point of its time", async ({ page }) => {
    const at = (Date.now() - 60_000) * 1_000_000;
    await openTimeSeries(page, {
      points: [
        { metric: METRIC, value: 1, timestamp: at, tags: { host: "n1" } },
        { metric: METRIC, value: 2, timestamp: at, tags: { host: "n2" } },
      ],
    });
    await openMetric(page);
    await expect(page.getByTestId("ts-points-row")).toHaveCount(2);
    const url = new URL(page.url());
    expect(url.href).toContain("ts-metric-");
    await page.goto(url.href.replace(`ts-metric-${METRIC}`, encodeURIComponent(`ts-point-${METRIC}/${at}`)));
    await expect(page.getByTestId("ts-point-sheet").getByText("host=n1", { exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
  });

  test("an aggregate without an interval shows the start of the range", async ({ page }) => {
    const server = await openTimeSeries(page);
    await openMetric(page);
    const card = page.getByTestId("ts-aggregate-card");
    await expect(card.getByTestId("ts-agg-function").locator("option", { hasText: "Percentile" })).toHaveText("Percentile (p99)");
    await card.getByTestId("ts-agg-interval").fill("");
    await card.getByTestId("ts-agg-run").click();

    const results = page.getByTestId("ts-agg-results");
    await expect(results.getByTestId("ts-agg-value")).toHaveText("4.5");
    const start = server.aggregates[0]!.get("start_ns")!;
    expect(server.aggregates[0]!.has("interval_ns")).toBe(false);
    await expect(results.getByText(`${start} ns`, { exact: true })).toBeVisible();
    await expect(results.getByText(/1970|1969/)).toHaveCount(0);
  });

  test("a failed aggregate run after a good one is shown as failed, not as empty", async ({ page }) => {
    const server = await openTimeSeries(page);
    await openMetric(page);
    const card = page.getByTestId("ts-aggregate-card");
    await card.getByTestId("ts-agg-run").click();
    await expect(card.getByTestId("ts-agg-value")).toHaveText("4.5");

    server.failAggregate = true;
    await card.getByTestId("ts-agg-run").click();
    await expect(card.getByTestId("ts-agg-error")).toHaveText("The aggregate failed, so there is no result to show.");
    await expect(card.getByTestId("ts-agg-empty")).toHaveCount(0);
    await expect(card.getByTestId("ts-agg-results")).toHaveCount(0);

    server.failAggregate = false;
    await card.getByTestId("ts-agg-run").click();
    await expect(card.getByTestId("ts-agg-value")).toHaveText("4.5");
    await expect(card.getByTestId("ts-agg-error")).toHaveCount(0);
  });

  test("the metrics request sends its limit and a full answer says it is cut", async ({ page }) => {
    const names = Array.from({ length: 1000 }, (_, i) => `m.${String(i).padStart(4, "0")}`);
    const server = await openTimeSeries(page, { metrics: names });
    const notice = page.getByText("First 1000 metrics. Use the prefix to narrow the list.");
    await expect(notice).toBeVisible({ timeout: LOAD_TIMEOUT });
    expect(server.metricRequests[0]!.get("limit")).toBe("1000");

    server.metrics = names.slice(1);
    await refresh(page);
    await expect(page.getByText("999 metrics", { exact: true })).toBeVisible();
    await expect(notice).toHaveCount(0);
  });

  test("a failed metrics load is shown as failed, and Retry recovers", async ({ page }) => {
    const server = await openTimeSeries(page, { failMetrics: true });
    await expect(page.getByRole("heading", { name: "Could not load metrics" })).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByText("No metrics found")).toHaveCount(0);

    server.failMetrics = false;
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.getByTestId("ts-metrics-row")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "Could not load metrics" })).toHaveCount(0);

    // The same list again: the rows stay, marked as old.
    server.failMetrics = true;
    await refresh(page);
    await expect(page.getByText("Could not refresh the metrics. This is the last list that loaded.")).toBeVisible();
    await expect(page.getByTestId("ts-metrics-row")).toHaveCount(1);

    // Another prefix: the old rows do not answer it.
    await page.getByLabel("Metric prefix").fill("mem");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Could not load metrics" })).toBeVisible();
    await expect(page.getByTestId("ts-metrics-row")).toHaveCount(0);
  });

  test("a failed points load is shown as failed, and Retry recovers", async ({ page }) => {
    const server = await openTimeSeries(page, {
      failPoints: true,
      points: [{ metric: METRIC, value: 1, timestamp: (Date.now() - 60_000) * 1_000_000 }],
    });
    await openMetric(page);
    const failed = page.getByRole("heading", { name: "Could not load data points" });
    await expect(failed).toBeVisible({ timeout: LOAD_TIMEOUT });
    await expect(page.getByText("No data points found")).toHaveCount(0);

    server.failPoints = false;
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.getByTestId("ts-points-row")).toHaveCount(1);
    await expect(failed).toHaveCount(0);

    // The same range again: the rows stay, marked as old.
    server.failPoints = true;
    await refresh(page);
    await expect(page.getByText("Could not refresh the data points. These are the last ones that loaded.")).toBeVisible();
    await expect(page.getByTestId("ts-points-row")).toHaveCount(1);

    // Another range: the old rows do not answer it.
    await range(page).getByRole("button", { name: "7d", exact: true }).click();
    await expect(failed).toBeVisible();
    await expect(page.getByTestId("ts-points-row")).toHaveCount(0);
  });

  test("a late metrics answer does not replace a newer one", async ({ page }) => {
    await openTimeSeries(page);
    await expect(page.getByTestId("ts-metrics-row")).toHaveCount(1);
    let release = (): void => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/ts/metrics**", async (route) => {
      const prefix = new URL(route.request().url()).searchParams.get("prefix") ?? "";
      if (prefix === "slow") await held;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ metrics: [`${prefix}.one`] }) });
    });
    // Search and Refresh wait for a running load; the reload after a write does not.
    const field = page.getByLabel("Metric prefix");
    const slow = page.waitForResponse((r) => r.url().includes("prefix=slow"));
    await field.fill("slow");
    await field.press("Enter");
    await field.fill("fast");
    await page.getByRole("button", { name: "Write", exact: true }).first().click();
    const sheet = page.getByRole("dialog", { name: "Write data point" });
    await sheet.getByPlaceholder("cpu.usage").fill(METRIC);
    await sheet.getByPlaceholder("42.5").fill("1");
    await sheet.getByRole("button", { name: "Write" }).click();
    await expect(page.getByTestId("ts-metrics-row")).toHaveText(/fast\.one/);
    release();
    await (await slow).finished();
    await expect(page.getByTestId("ts-metrics-row")).toHaveText(/fast\.one/);
  });
});

test.describe("Time series across databases (web mode)", () => {
  test.use({
    webMockState: { ...webState, databases: [...webState.databases!, { name: "archive", backend: "pebble", status: "open" }] },
  });

  test("a failed load never leaves another database's list", async ({ page }) => {
    const server = await openTimeSeries(page);
    await page.locator("aside").getByText("archive").click();
    await expect(page.locator(".breadcrumbs").getByText("archive", { exact: false })).toBeVisible();
    server.metrics = ["archive-only"];
    await page.getByRole("tab", { name: "Time series", exact: true }).click();
    const row = page.getByTestId("ts-metrics-row");
    await expect(row).toHaveText(/archive-only/);

    // Back to the first database's page, past the second one's opening tab.
    server.failMetrics = true;
    await page.evaluate(() => history.go(-2));
    await expect(page.locator(".breadcrumbs").getByText("default", { exact: false })).toBeVisible();
    await expect(page.getByText("Could not load metrics", { exact: true })).toBeVisible();
    await expect(row).toHaveCount(0);
  });
});
