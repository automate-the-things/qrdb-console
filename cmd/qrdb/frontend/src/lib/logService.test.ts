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

// Unit tests for isLogServiceAbsent, which decides whether the log pages show.
// Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import { isLogServiceAbsent } from "./logService.ts";

/** An error as the SDK or a binding rejects with it, with the given fields. */
function failure(message: string, fields: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(message), fields);
}

test("another status than 501 leaves the service present, whatever the text says", () => {
  for (const field of ["statusCode", "status"]) {
    for (const text of ["failed to read entry 501", "codec not implemented", "entry must not be nil"]) {
      assert.equal(isLogServiceAbsent(failure(text, { [field]: 500 })), false, `${field}: ${text}`);
    }
  }
});

test("a 501 says the service is absent, whatever the text says", () => {
  assert.equal(isLogServiceAbsent(failure("request failed", { statusCode: 501 })), true);
  assert.equal(isLogServiceAbsent(failure("request failed", { status: 501 })), true);
});

test("without a status the text decides", () => {
  for (const text of ["embedded: vlog must not be nil", "HTTP 501", "service not implemented: vlog"]) {
    assert.equal(isLogServiceAbsent(text), true, text);
    assert.equal(isLogServiceAbsent(failure(text)), true, text);
    // The SDK's TransportError has status 0 or none when no answer came.
    assert.equal(isLogServiceAbsent(failure(text, { statusCode: 0 })), true, text);
    assert.equal(isLogServiceAbsent(failure(text, { statusCode: undefined })), true, text);
  }
  assert.equal(isLogServiceAbsent("connection refused"), false);
  assert.equal(isLogServiceAbsent(failure("connection refused")), false);
});

test("the errors named for an absent service say so without a status", () => {
  assert.equal(isLogServiceAbsent(failure("vlog", { name: "NotImplementedError" })), true);
  assert.equal(isLogServiceAbsent(failure("vlog", { name: "NilServiceError" })), true);
});

test("a value that is no error leaves the service present", () => {
  for (const value of [null, undefined, 501]) assert.equal(isLogServiceAbsent(value), false);
});
