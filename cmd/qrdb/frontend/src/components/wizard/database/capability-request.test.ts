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
import { CapabilityRequest, type CapabilitySource, type ProtocolAnswer } from "./capability-request.ts";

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
  const firstDone = request.ask(first.source, (a) => seen.push(a));
  const secondDone = request.ask(second.source, (a) => seen.push(a));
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
  const firstDone = request.ask(first.source, (a) => seen.push(a));
  void request.ask(heldCall().source, (a) => seen.push(a));
  first.answer({ etcd: false });
  await firstDone;
  expect(seen).toEqual([]);
});

test("a refused call reports the reason, no etcd and no SQL flags", async () => {
  const call = heldCall();
  const seen: ProtocolAnswer[] = [];
  const done = new CapabilityRequest().ask(call.source, (a) => seen.push(a));
  call.fail("permission denied");
  await done;
  expect(seen).toEqual([
    { etcd: false, sql: { sql: undefined, mysql: undefined, postgresql: undefined }, error: "permission denied" },
  ]);
});
