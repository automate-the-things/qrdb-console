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
import { volumePoolColumns } from "./volume-pool-columns.ts";

const BYTE_COLUMNS = ["capacity", "reserved", "used"] as const;

test("the byte columns sort by the number and offer no filter", () => {
  const row = { capacityBytes: 4096, reservedBytes: 2048, usedBytes: 1024 };
  const values = BYTE_COLUMNS.map((id) => {
    const column = volumePoolColumns.find((c) => c.id === id);
    expect(column?.sortable).toBe(true);
    expect(column?.filterable ?? false).toBe(false);
    expect(column?.filterType).toBeUndefined();
    return typeof column?.accessor === "function" ? column.accessor(row as never) : undefined;
  });
  expect(values).toEqual([4096, 2048, 1024]);
});
