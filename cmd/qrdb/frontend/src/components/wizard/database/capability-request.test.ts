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
import type { CapabilitiesResponse } from "@qrdb/sdk";
import {
  CapabilityRequest,
  choiceRefusal,
  refusalBeforeCreate,
  type CapabilitySource,
  type ProtocolAnswer,
} from "./capability-request.ts";

/** A capabilities call that the test answers or fails by hand. */
function heldCall(): { source: CapabilitySource; answer: (flags: object) => void; fail: (reason: string) => void } {
  let resolve: (caps: CapabilitiesResponse) => void = () => {};
  let reject: (err: Error) => void = () => {};
  const promise = new Promise<CapabilitiesResponse>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {
    source: { capabilities: () => promise },
    answer: (flags) => resolve(flags as CapabilitiesResponse),
    fail: (reason) => reject(new Error(reason)),
  };
}

test("the failure of an earlier visit does not count after a later visit was answered", async () => {
  const request = new CapabilityRequest();
  const first = heldCall();
  const second = heldCall();
  const seen: ProtocolAnswer[] = [];
  const firstDone = request.ask(first.source, "p1", (a) => seen.push(a));
  const secondDone = request.ask(second.source, "p1", (a) => seen.push(a));
  second.answer({ etcd: true });
  await secondDone;
  first.fail("permission denied");
  await firstDone;
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ etcd: true, error: "" });
});

test("the answer of an earlier visit does not count while the later one is pending", async () => {
  const request = new CapabilityRequest();
  const first = heldCall();
  const seen: ProtocolAnswer[] = [];
  const firstDone = request.ask(first.source, "p1", (a) => seen.push(a));
  void request.ask(heldCall().source, "p1", (a) => seen.push(a));
  first.answer({ etcd: false });
  await firstDone;
  expect(seen).toEqual([]);
});

test("a refused call reports the reason, no etcd and no SQL flags", async () => {
  const call = heldCall();
  const seen: ProtocolAnswer[] = [];
  const done = new CapabilityRequest().ask(call.source, "p1", (a) => seen.push(a));
  call.fail("permission denied");
  await done;
  expect(seen).toEqual([
    { etcd: false, sql: { sql: undefined, mysql: undefined, postgresql: undefined }, error: "permission denied" },
  ]);
});

test("the create step waits for the pending answer, which the visit has taken by then", async () => {
  const request = new CapabilityRequest();
  const call = heldCall();
  const order: string[] = [];
  void request.ask(call.source, "p1", () => order.push("visit"));
  const waited = request.answerOf(call.source, "p1").then((answer) => {
    order.push("create");
    return answer;
  });
  await new Promise((resolve) => setImmediate(resolve));
  expect(order).toEqual([]);
  call.answer({ etcd: false, mysql: false });
  expect((await waited).sql.mysql).toBe(false);
  expect(order).toEqual(["visit", "create"]);
});

test("the answer of another server does not count for the create", async () => {
  const request = new CapabilityRequest();
  const other = heldCall();
  other.answer({ mysql: false });
  await request.ask(other.source, "p1", () => undefined);
  const active = heldCall();
  active.answer({ mysql: true });
  expect((await request.answerOf(active.source, "p2")).sql.mysql).toBe(true);
});

const served: ProtocolAnswer = { etcd: true, sql: { sql: true, mysql: true, postgresql: true }, error: "" };
const none: ProtocolAnswer = { etcd: false, sql: { sql: false, mysql: false, postgresql: false }, error: "" };
const refused: ProtocolAnswer = {
  etcd: false,
  sql: { sql: undefined, mysql: undefined, postgresql: undefined },
  error: "permission denied",
};

test("a choice is refused for exactly the protocols the server does not serve", () => {
  const all = { mysql: true, postgresql: true, etcd: true };
  expect(choiceRefusal(all, served)).toBe("");
  expect(choiceRefusal({ mysql: false, postgresql: false, etcd: false }, none)).toBe("");
  expect(choiceRefusal({ mysql: true, postgresql: false, etcd: false }, none)).toBe(
    "The database was not created: this server does not support MySQL.",
  );
  expect(choiceRefusal(all, none)).toBe(
    "The database was not created: this server does not support MySQL and PostgreSQL and etcd.",
  );
});

test("the create waits for the answer when only one protocol is chosen, whichever it is", async () => {
  const nothing = { mysql: false, postgresql: false, etcd: false };
  for (const [chosen, name] of [["mysql", "MySQL"], ["postgresql", "PostgreSQL"], ["etcd", "etcd"]] as const) {
    const request = new CapabilityRequest();
    const call = heldCall();
    void request.ask(call.source, "p1", () => undefined);
    let settled = false;
    const refusal = refusalBeforeCreate(request, call.source, "p1", { ...nothing, [chosen]: true });
    void refusal.then(() => (settled = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled, `${name} before the answer`).toBe(false);
    call.answer({ etcd: false, mysql: false, postgresql: false });
    expect(await refusal).toBe(`The database was not created: this server does not support ${name}.`);
  }
});

test("the create without a protocol does not wait for the answer", async () => {
  const request = new CapabilityRequest();
  const call = heldCall();
  void request.ask(call.source, "p1", () => undefined);
  expect(await refusalBeforeCreate(request, call.source, "p1", { mysql: false, postgresql: false, etcd: false })).toBe("");
});

test("a refused capabilities call refuses etcd and no SQL protocol", () => {
  expect(choiceRefusal({ mysql: true, postgresql: true, etcd: false }, refused)).toBe("");
  expect(choiceRefusal({ mysql: true, postgresql: false, etcd: true }, refused)).toBe(
    "The database was not created: etcd is selected and the server's capabilities could not be read: permission denied",
  );
});
