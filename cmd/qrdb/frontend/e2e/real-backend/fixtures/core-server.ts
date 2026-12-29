// Copyright 2026 Jeremy Hahn
// SPDX-License-Identifier: Apache-2.0

/**
 * core-server.ts
 *
 * Where the real-backend tier finds the go-qrdb binaries: the pinned core
 * server release (scripts/core-pins.sh, handbook gui-projects.md §3).
 * CI unpacks the release asset into .core/server; `make e2e` only sets
 * CORE_SERVER_DIR to that directory and CORE_SERVER_ASSET to the asset's name,
 * so outside CI unpack it there first. The asset holds one top directory named after itself, so `qrdbd` and `qrdb` are
 * at CORE_SERVER_DIR/<asset without .tar.gz>/<binary>. QRDBD_BIN and QRDB_BIN
 * name a binary directly and take precedence.
 */

import { join } from "path";

const OVERRIDE = { qrdbd: "QRDBD_BIN", qrdb: "QRDB_BIN" } as const;

/** coreServerBin is the path of the named go-qrdb binary for this run. */
export function coreServerBin(name: keyof typeof OVERRIDE): string {
  const override = process.env[OVERRIDE[name]];
  if (override) return override;
  const dir = process.env["CORE_SERVER_DIR"];
  const asset = process.env["CORE_SERVER_ASSET"];
  if (!dir || !asset?.endsWith(".tar.gz")) {
    throw new Error(
      `${name}: set ${OVERRIDE[name]}, or CORE_SERVER_DIR and a CORE_SERVER_ASSET ending in .tar.gz (make e2e sets both from scripts/core-pins.sh)`,
    );
  }
  return join(dir, asset.slice(0, -".tar.gz".length), name);
}
