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

// Unit tests for the vector forms' parsers: what they accept is sent as
// typed, everything else is refused.

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import { parseBatchVectors, parseVectorStrict, vectorIdError } from "./vector.ts";

test("a vector ID from 1 to 2^53 - 1 is accepted", () => {
  for (const id of ["1", "9007199254740991"]) assert.equal(vectorIdError(id), null, id);
});

test("any other vector ID is refused by name", () => {
  for (const id of ["", "0", "007", "-1", "1.5", "v1", "9007199254740992"]) {
    const error = vectorIdError(id);
    assert.ok(error !== null, `"${id}" was accepted`);
    assert.ok(error.includes(id === "" ? '""' : id), error);
  }
});

test("a batch refuses the same IDs and names the item", () => {
  const batch = (id: string): string => JSON.stringify([{ id: "1", vector: [0.1] }, { id, vector: [0.2] }]);
  assert.ok(Array.isArray(parseBatchVectors(batch("2"))));
  assert.match(String(parseBatchVectors(batch("v1"))), /^Batch item 2 id "v1" /);
  assert.match(String(parseBatchVectors(batch("0"))), /^Batch item 2 id "0" /);
  assert.equal(
    parseBatchVectors(batch("9007199254740993")),
    "Batch item 2 id 9007199254740993 exceeds the largest exact numeric id (9007199254740991).",
  );
});

test("comma-separated numbers parse to a vector", () => {
  assert.deepEqual(parseVectorStrict("0.1, 0.2"), { value: [0.1, 0.2], error: "", incomplete: false });
});

test("a malformed vector entry is an error that names it", () => {
  for (const bad of ["1.5x", "1e309"]) {
    const { value, error } = parseVectorStrict(`0.1, ${bad}, 0.3`);
    assert.equal(value, null);
    assert.ok(error.includes(bad), error);
  }
});

test("an empty entry beside others is an error, marked incomplete", () => {
  for (const raw of ["0.1,,0.3", "0.1,"]) {
    const { value, error, incomplete } = parseVectorStrict(raw);
    assert.equal(value, null);
    assert.equal(error, "Vector entry 2 is empty.");
    assert.equal(incomplete, true);
  }
  // A malformed number is reported before an empty entry.
  assert.equal(parseVectorStrict("0.1,,abc").error, "Invalid number: abc");
});

test("empty input is no vector and no error", () => {
  for (const raw of ["", "  ", ","]) {
    assert.deepEqual(parseVectorStrict(raw), { value: null, error: "", incomplete: false });
  }
});
