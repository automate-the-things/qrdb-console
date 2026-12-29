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

// The life of a watch in the browser: each watch keeps its own chip and
// request before the server has named it, can be cancelled after its tab was
// left, and says why it ended when the server ends it.

import type { Page } from "@playwright/test";
import { defaultWebMockState, webTest as test, expect } from "./fixtures/web-mode-mock.ts";
import { test as bindingTest, secondLaunchEmbeddedState } from "./fixtures/wails-mock.ts";

const LOAD_TIMEOUT = 15_000;

interface WatchStub {
  /** Requests sent for key, and how many of them were aborted. */
  count(key: string): { sent: number; aborted: number };
  /** Sends one frame on the open stream of key. */
  send(key: string, frame: Record<string, unknown>): void;
}

/**
 * Answers fetch for /watch with a stream that stays open and sends nothing
 * until the test does, as the server answers a quiet key. Every other request
 * keeps the page's routes.
 */
async function stubWatchStreams(page: Page): Promise<void> {
  await page.addInitScript(() => {
    interface Stream {
      key: string;
      aborted: boolean;
      controller: ReadableStreamDefaultController<Uint8Array>;
    }
    const streams: Stream[] = [];
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
      if (url.pathname !== "/watch") return realFetch(input, init);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const stream: Stream = { key: url.searchParams.get("key") ?? "", aborted: false, controller };
          streams.push(stream);
          init?.signal?.addEventListener("abort", () => {
            stream.aborted = true;
            controller.error(new DOMException("aborted", "AbortError"));
          });
        },
      });
      return Promise.resolve(new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
    };
    const stub: WatchStub = {
      count: (key) => {
        const own = streams.filter((s) => s.key === key);
        return { sent: own.length, aborted: own.filter((s) => s.aborted).length };
      },
      send: (key, frame) => {
        const stream = streams.find((s) => s.key === key && !s.aborted);
        if (stream === undefined) throw new Error(`no open watch on ${key}`);
        stream.controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`));
      },
    };
    (window as unknown as { __watch: WatchStub }).__watch = stub;
  });
}

function requests(page: Page, key: string): Promise<{ sent: number; aborted: number }> {
  return page.evaluate((k) => (window as unknown as { __watch: WatchStub }).__watch.count(k), key);
}

async function sendFrame(page: Page, key: string, frame: Record<string, unknown>): Promise<void> {
  await page.evaluate(({ k, f }) => (window as unknown as { __watch: WatchStub }).__watch.send(k, f), {
    k: key,
    f: frame,
  });
}

/** A put of key, with key and value in base64 as the server sends them. */
function putFrame(watchId: number, key: string, value: string): Record<string, unknown> {
  const b64 = (s: string): string => Buffer.from(s).toString("base64");
  return {
    watch_id: watchId,
    revision: 3,
    events: [
      { type: 0, kv: { key: b64(key), value: b64(value), create_revision: 3, mod_revision: 3, version: 1, lease: 0 } },
    ],
  };
}

const chip = (page: Page, key: string) => page.locator(`[aria-label='Cancel watch ${key}']`);

async function openTab(page: Page, name: string): Promise<void> {
  await page.getByRole("tab", { name, exact: true }).click();
}

async function startWatch(page: Page, key: string): Promise<void> {
  await page.getByPlaceholder("Exact key...").fill(key);
  await page.getByRole("button", { name: "Start watch" }).click();
  await expect.poll(async () => (await requests(page, key)).sent).toBe(1);
  await expect(page.getByPlaceholder("Exact key...")).toHaveValue("");
}

test.describe("Watch lifecycle", () => {
  test.use({
    webMockState: {
      ...defaultWebMockState,
      databases: [
        { name: "orders", backend: "pebble", status: "open" },
        { name: "billing", backend: "pebble", status: "open" },
      ],
    },
  });

  test.beforeEach(async ({ page }) => {
    await stubWatchStreams(page);
    // The workspace opens on the Data tab, which lists keys.
    await page.route("**/kv/scan**", (route) => route.fulfill({ json: { kvs: [], more: false } }));
    await page.route("**/kv/revision**", (route) => route.fulfill({ json: { revision: 1 } }));
    await page.goto("/");
    await page.locator("aside").getByText("orders").click();
    await openTab(page, "Watch");
    await expect(page.getByRole("heading", { name: "Watch", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
  });

  test("two watches the server has not named yet are cancelled one by one", async ({ page }) => {
    await startWatch(page, "a");
    await startWatch(page, "b");
    await expect(page.getByText("2 active watches")).toBeVisible();
    await expect(chip(page, "a")).toHaveCount(1);
    await expect(chip(page, "b")).toHaveCount(1);

    await chip(page, "a").click();
    await expect(chip(page, "a")).toHaveCount(0);
    await expect(chip(page, "b")).toHaveCount(1);
    expect(await requests(page, "a")).toEqual({ sent: 1, aborted: 1 });
    expect(await requests(page, "b")).toEqual({ sent: 1, aborted: 0 });
  });

  test("a watch is still cancelled after the server named it", async ({ page }) => {
    await startWatch(page, "b");
    await sendFrame(page, "b", putFrame(7, "b", "seven"));
    await expect(page.getByTestId("watch-events").getByText("seven")).toBeVisible();

    await chip(page, "b").click();
    await expect(chip(page, "b")).toHaveCount(0);
    expect(await requests(page, "b")).toEqual({ sent: 1, aborted: 1 });
    // The user cancelled it, so nothing reports an end.
    await expect(page.getByText(/Watch on "b" ended/)).toHaveCount(0);
  });

  test("a watch the server ends says why, once", async ({ page }) => {
    await startWatch(page, "a");
    await startWatch(page, "b");
    const ended = { watch_id: 7, revision: 3, events: [], canceled: true, cancel_reason: "compacted" };
    await page.evaluate((frame) => {
      const stub = (window as unknown as { __watch: WatchStub }).__watch;
      stub.send("b", frame);
      stub.send("b", frame);
    }, ended);

    await expect(page.getByText('Watch on "b" ended: compacted', { exact: true })).toHaveCount(1);
    await expect(chip(page, "b")).toHaveCount(0);
    await expect(chip(page, "a")).toHaveCount(1);
    expect(await requests(page, "a")).toEqual({ sent: 1, aborted: 0 });
  });

  test("a watch the server ends without a reason says that it ended", async ({ page }) => {
    await startWatch(page, "b");
    await sendFrame(page, "b", { watch_id: 7, revision: 3, events: [], canceled: true });

    await expect(page.getByText('Watch on "b" ended.', { exact: true })).toBeVisible();
    await expect(chip(page, "b")).toHaveCount(0);
  });

  test("a watch is cancelled after its tab was left", async ({ page }) => {
    await startWatch(page, "a");
    await openTab(page, "Data");
    await expect(page.getByRole("heading", { name: "Keys", exact: true })).toBeVisible();
    await openTab(page, "Watch");

    await chip(page, "a").click();
    await expect(chip(page, "a")).toHaveCount(0);
    expect(await requests(page, "a")).toEqual({ sent: 1, aborted: 1 });
  });

  test("Cancel all reaches the watches of a tab that was left", async ({ page }) => {
    await startWatch(page, "a");
    await startWatch(page, "b");
    await openTab(page, "Data");
    await expect(page.getByRole("heading", { name: "Keys", exact: true })).toBeVisible();
    await openTab(page, "Watch");

    await page.getByRole("button", { name: "Cancel all" }).click();
    await expect(page.getByText(/active watch/)).toHaveCount(0);
    expect(await requests(page, "a")).toEqual({ sent: 1, aborted: 1 });
    expect(await requests(page, "b")).toEqual({ sent: 1, aborted: 1 });
  });

  test("a watch is cancelled from the Watch tab of another database", async ({ page }) => {
    await startWatch(page, "a");
    await page.locator("aside").getByText("billing", { exact: true }).click();
    await expect(page.locator(".breadcrumbs").getByText("billing")).toBeVisible();
    await openTab(page, "Watch");
    const chips = page.getByRole("region", { name: "Active watches" });
    await expect(chips.getByText("orders", { exact: true })).toBeVisible();
    expect(await requests(page, "a")).toEqual({ sent: 1, aborted: 0 });

    await chip(page, "a").click();
    await expect(chip(page, "a")).toHaveCount(0);
    expect(await requests(page, "a")).toEqual({ sent: 1, aborted: 1 });
  });

  test("a watch of one server is neither shown nor cancelled on another", async ({ page }) => {
    const second = "https://second-server.test:9443";
    await page.route(`${second}/**`, (route) => {
      const path = new URL(route.request().url()).pathname;
      let body: unknown = { sealed: false, initialized: true };
      if (path.includes("database")) body = { databases: [{ name: "stock", backend: "pebble", status: "open" }] };
      if (path.includes("health")) body = { status: "ok" };
      if (path === "/kv/scan") body = { kvs: [], more: false };
      if (path === "/kv/revision") body = { revision: 1 };
      return route.fulfill({
        json: body,
        headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      });
    });
    await page.evaluate((address) => {
      const profile = (id: string, name: string, target: string, builtin: boolean) => ({
        id,
        name,
        type: "external",
        external: { transport: "rest", address: target },
        builtin,
        createdAt: "2026-01-01T00:00:00Z",
      });
      const profiles = [profile("self", "This Server", location.origin, true), profile("second", "Second", address, false)];
      localStorage.setItem("qrdb:profiles:v1", JSON.stringify(profiles));
      localStorage.setItem("qrdb:active-profile:v1", "self");
    }, second);
    const aside = page.locator("aside");
    const crumbs = page.locator(".breadcrumbs");
    const openWatch = async (database: string): Promise<void> => {
      await aside.getByText(database, { exact: true }).first().click();
      await expect(crumbs.getByText(database)).toBeVisible({ timeout: LOAD_TIMEOUT });
      await openTab(page, "Watch");
      await expect(page.getByRole("heading", { name: "Watch", exact: true })).toBeVisible({ timeout: LOAD_TIMEOUT });
    };
    await page.goto("/");
    await expect(crumbs.getByText("Home")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await openWatch("orders");
    await startWatch(page, "a");
    await sendFrame(page, "a", putFrame(1, "a", "from-first"));
    await expect(page.getByTestId("watch-events")).toContainText("from-first");

    await aside.getByText("Second", { exact: true }).first().click();
    await expect(crumbs.getByText("Second")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await openWatch("stock");
    await startWatch(page, "b");
    await expect(chip(page, "b")).toHaveCount(1);
    await expect(chip(page, "a")).toHaveCount(0);
    await expect(page.getByTestId("watch-events")).not.toContainText("from-first");
    await page.getByRole("button", { name: "Cancel all" }).click();
    await expect(chip(page, "b")).toHaveCount(0);
    expect(await requests(page, "a")).toEqual({ sent: 1, aborted: 0 });

    await aside.getByText("This Server", { exact: true }).first().click();
    await expect(crumbs.getByText("This Server")).toBeVisible({ timeout: LOAD_TIMEOUT });
    await openWatch("orders");
    await expect(chip(page, "a")).toHaveCount(1);
    await expect(page.getByTestId("watch-events")).toContainText("from-first");
  });

  test("a chip names the database it watches", async ({ page }) => {
    await startWatch(page, "a");
    const chips = page.getByRole("region", { name: "Active watches" });
    await expect(chips.getByText("orders", { exact: true })).toBeVisible();
  });
});

/** The ids the binding gave each watched key, and the ids it was told to cancel. */
interface BindingCalls {
  started: Record<string, number>;
  cancelled: unknown[][];
}

/**
 * Records the watch calls that reach the binding. Its ids start at 701, far
 * from the ids the page counts for itself, so one cannot pass for the other.
 */
async function recordWatchCalls(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      go: {
        main: {
          WatchBinding: {
            Watch: (database: string, key: string) => Promise<number>;
            CancelWatch: (...args: unknown[]) => Promise<void>;
          };
        };
      };
      __watchCalls: BindingCalls;
    };
    const calls: BindingCalls = { started: {}, cancelled: [] };
    w.__watchCalls = calls;
    let lastId = 700;
    w.go.main.WatchBinding.Watch = (_database, key) => {
      calls.started[key] = ++lastId;
      return Promise.resolve(lastId);
    };
    w.go.main.WatchBinding.CancelWatch = (...args) => {
      calls.cancelled.push(args);
      return Promise.resolve();
    };
  });
}

function watchCalls(page: Page): Promise<BindingCalls> {
  return page.evaluate(() => (window as unknown as { __watchCalls: BindingCalls }).__watchCalls);
}

bindingTest.describe("Watch ids at the binding after the tab was left", () => {
  bindingTest.use({
    mockState: {
      ...secondLaunchEmbeddedState,
      databases: [{ name: "orders", backend: "pebble", status: "open" }],
    },
  });

  bindingTest.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.locator("aside").getByText("orders").click();
    await openTab(page, "Watch");
    await recordWatchCalls(page);
    for (const key of ["a", "b", "c"]) {
      await page.getByPlaceholder("Exact key...").fill(key);
      await page.getByRole("button", { name: "Start watch" }).click();
      await expect(chip(page, key)).toHaveCount(1);
    }
    expect(await watchCalls(page)).toEqual({ started: { a: 701, b: 702, c: 703 }, cancelled: [] });

    await openTab(page, "Data");
    await expect(page.getByRole("heading", { name: "Keys", exact: true })).toBeVisible();
    await openTab(page, "Watch");
  });

  bindingTest("Cancel sends the id of its own watch", async ({ page }) => {
    await chip(page, "b").click();
    await expect(chip(page, "b")).toHaveCount(0);
    await expect.poll(async () => (await watchCalls(page)).cancelled).toEqual([[702]]);
    await expect(chip(page, "a")).toHaveCount(1);
    await expect(chip(page, "c")).toHaveCount(1);
  });

  bindingTest("a watch whose cancellation fails stays with its error until it is cancelled", async ({ page }) => {
    await page.evaluate(() => {
      const w = window as unknown as {
        go: { main: { WatchBinding: { CancelWatch: (id: number) => Promise<void> } } };
      };
      const binding = w.go.main.WatchBinding;
      const confirm = binding.CancelWatch;
      binding.CancelWatch = (id) => {
        binding.CancelWatch = confirm;
        return Promise.reject(`cancel of ${id}: connection lost`);
      };
    });
    await chip(page, "b").click();
    await expect(page.getByTestId("watch-cancel-error")).toHaveText("Not cancelled: cancel of 702: connection lost");
    await expect(chip(page, "b")).toHaveCount(1);

    await page.getByRole("button", { name: "Cancel all" }).click();
    await expect(page.getByText(/active watch/)).toHaveCount(0);
    await expect.poll(async () => (await watchCalls(page)).cancelled).toEqual([[701], [702], [703]]);
  });

  bindingTest("Cancel all sends the id of every watch once", async ({ page }) => {
    await page.getByRole("button", { name: "Cancel all" }).click();
    await expect(page.getByText(/active watch/)).toHaveCount(0);
    await expect.poll(async () => (await watchCalls(page)).cancelled).toEqual([[701], [702], [703]]);
  });
});
