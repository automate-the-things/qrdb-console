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

/**
 * Desktop tier teardown: disconnect the embedded profile through the real
 * binding (so the store closes cleanly before `wails dev` is stopped), then
 * remove the run's temp home.
 */

import { existsSync, rmSync } from "node:fs";
import { chromium, type FullConfig } from "@playwright/test";
import {
  callBinding,
  desktopHome,
  profileFilePath,
  recordedProfile,
  waitForBindings,
} from "./desktop-env.ts";

export default async function globalTeardown(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL;
  const home = desktopHome();
  try {
    if (baseURL !== undefined && existsSync(profileFilePath())) {
      const { id } = recordedProfile();
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto(baseURL);
        await waitForBindings(page, 30_000);
        await callBinding<void>(page, "ConnectionManagerBinding", "Disconnect", id);
      } finally {
        await browser.close();
      }
    }
  } catch (err) {
    // The app may already be gone; the temp home is removed either way.
    console.warn(`desktop tier teardown: disconnect failed: ${String(err)}`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
