// Copyright 2026 Jeremy Hahn
// SPDX-License-Identifier: Apache-2.0

// package.json and package-lock.json agree, and the lock ties every package,
// the @qrdb/sdk release tarball included, to known bytes (review of #3).
// Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

interface LockEntry {
  readonly version?: string;
  readonly resolved?: string;
  readonly integrity?: string;
  readonly link?: boolean;
  readonly inBundle?: boolean;
  readonly extraneous?: boolean;
  readonly libc?: readonly string[];
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
}

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const manifest = read("../../package.json") as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};
const lock = read("../../package-lock.json") as { packages: Record<string, LockEntry> };
const root = lock.packages[""] ?? {};
const SDK = "@qrdb/sdk";

// While go-qrdb publishes no SDK (the root Makefile's WEB_SKIP reason), its
// release URL has no bytes to lock, so the SDK alone may be missing.
const sdkUnpublished = readFileSync(new URL("../../../../../Makefile", import.meta.url), "utf8").includes(
  "WEB_SKIP.qrdb-console := core-sdk-unpublished",
);

const without = (deps: Record<string, string>, name: string): Record<string, string> =>
  Object.fromEntries(Object.entries(deps).filter(([k]) => k !== name));

test("the lock's root dependencies are package.json's", () => {
  const deps = sdkUnpublished ? without(manifest.dependencies, SDK) : manifest.dependencies;
  const locked = sdkUnpublished ? without(root.dependencies ?? {}, SDK) : root.dependencies;
  assert.deepEqual(locked, deps);
  assert.deepEqual(root.devDependencies, manifest.devDependencies);
});

test("every locked package has a resolved URL and a sha512 integrity", () => {
  for (const [path, entry] of Object.entries(lock.packages)) {
    // A bundled package ships inside its parent's tarball, which is locked.
    if (path === "" || entry.link || entry.inBundle) continue;
    assert.ok(entry.resolved, `${path}: no resolved`);
    assert.match(entry.integrity ?? "", /^sha512-/, `${path}: no sha512 integrity`);
    assert.ok(!entry.extraneous, `${path}: extraneous`);
  }
});

test("the SDK is locked to its release tarball, by integrity", () => {
  const sdk = lock.packages[`node_modules/${SDK}`];
  if (sdkUnpublished) {
    assert.equal(sdk, undefined, "the SDK is locked while the Makefile says it is unpublished");
    return;
  }
  assert.ok(sdk, `${SDK} is not in the lock`);
  assert.equal(sdk.resolved, manifest.dependencies[SDK]);
  assert.match(sdk.integrity ?? "", /^sha512-/);
});

// A lock written by an npm older than the pinned one drops libc, and npm then
// installs glibc binaries on musl and the reverse. Where a binary comes in a
// gnu and a musl build, both must name their libc (a gnu build with no musl
// sibling, such as 32-bit arm in some packages, declares none upstream).
test("every linux binary with a gnu and a musl build names its libc", () => {
  const paths = Object.keys(lock.packages);
  const pairs = paths.filter((p) => /linux-.*gnu/.test(p) && paths.includes(p.replace("gnu", "musl")));
  assert.ok(pairs.length > 0);
  for (const gnu of pairs) {
    const musl = gnu.replace("gnu", "musl");
    assert.deepEqual(lock.packages[gnu]?.libc, ["glibc"], gnu);
    assert.deepEqual(lock.packages[musl]?.libc, ["musl"], musl);
  }
});

test("no lock entry points at the removed .deps or sdk/typescript paths", () => {
  for (const [path, entry] of Object.entries(lock.packages)) {
    for (const s of [path, entry.resolved ?? ""]) {
      assert.ok(!s.includes(".deps/") && !s.includes("sdk/typescript"), `${path}: ${s}`);
    }
  }
});
