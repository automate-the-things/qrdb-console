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

// Unit tests for the time series forms' parsers: what they accept is sent
// as typed, everything else is refused.

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import { parseBatch, parseTags, parseTimestampNs, parseValue } from "./ts.ts";

test("a series value must be a finite number as a whole", () => {
  assert.equal(parseValue("42.5"), 42.5);
  assert.equal(parseValue(" -3 "), -3);
  for (const bad of ["12oops", "1e309", "abc", ""]) {
    assert.equal(parseValue(bad), "value must be a valid number.", bad);
  }
});

test("a timestamp must be exact Unix nanoseconds", () => {
  assert.equal(parseTimestampNs("1700000000000000000"), 1700000000000000000);
  for (const bad of ["12oops", "1e309", "2026-01-01", "abc", "-1", ""]) {
    assert.equal(parseTimestampNs(bad), "timestamp must be Unix nanoseconds.", bad);
  }
  assert.equal(parseTimestampNs("9223372036854775808"), "timestamp is out of range.");
  assert.equal(
    parseTimestampNs("1700000000000000001"),
    "timestamp 1700000000000000001 cannot be represented exactly (nearest is 1700000000000000000).",
  );
});

test("tags parse to pairs, and an empty pair is ignored", () => {
  assert.deepEqual(parseTags("host=a"), [{ key: "host", value: "a" }]);
  assert.deepEqual(parseTags("host=a,"), [{ key: "host", value: "a" }]);
  assert.deepEqual(parseTags(""), []);
});

test("a tag without an equals sign or a key is an error that names it", () => {
  for (const bad of ["region", "=a", " =a"]) {
    const error = parseTags(`host=a,${bad}`);
    assert.ok(typeof error === "string", `"${bad}" was accepted`);
    assert.ok(error.includes(bad.trim()), error);
  }
});

test("a repeated tag key is an error that names it", () => {
  for (const raw of ["host=a,host=b", "host=a,region=eu, host =a"]) {
    assert.equal(parseTags(raw), 'tag key "host" is repeated.', raw);
  }
  assert.equal(
    parseBatch("m", "1700000000000000000,1,host=a\n1700000060000000000,2,host=a;host=b"),
    'Line 2: tag key "host" is repeated.',
  );
});

test("batch errors name the line", () => {
  assert.equal(parseBatch("m", "1700000000000000000,1\n1700000060000000000,12oops"), "Line 2: value must be a valid number.");
  assert.equal(parseBatch("m", "2026-01-01,1"), "Line 1: timestamp must be Unix nanoseconds.");
  assert.match(String(parseBatch("m", "1700000000000000000,1,host=a;region")), /^Line 1: .*region/);
  assert.deepEqual(parseBatch("m", "1700000000000000000,1,host=a"), [
    { metric: "m", value: 1, timestampNs: 1700000000000000000, tags: [{ key: "host", value: "a" }] },
  ]);
});
