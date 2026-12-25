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

export { adminPath, formatRoute, parseRoute, type Route } from "./routes.ts";
export {
  applyRoute,
  closeSheet,
  closeSheetReplace,
  initialRoute,
  openSheet,
  routeOf,
  routerStore,
  startRouter,
} from "./router.svelte.ts";
