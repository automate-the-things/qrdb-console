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
 * Global teardown for the real-backend Playwright suite.
 * Kills the shared daemon process and removes the temporary data directory.
 */

import { shutdownDaemon, shutdownMvccDaemon } from "./fixtures/daemon.ts";

async function globalTeardown(): Promise<void> {
  await shutdownDaemon();
  await shutdownMvccDaemon();
}

export default globalTeardown;
