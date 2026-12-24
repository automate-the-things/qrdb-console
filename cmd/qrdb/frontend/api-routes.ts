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

// API_PREFIXES lists the request paths the UI sends to the qrdb server.
//
// It is the one list two consumers share: vite.config.ts proxies each prefix
// to the server during development, and the mocked Playwright tier's API guard
// (e2e/fixtures/api-guard.ts) fails a test that sends a request under one of
// them without a mock to answer it. Keeping one list is what makes the guard
// complete: a prefix added for the proxy is guarded the moment it is added.
export const API_PREFIXES: readonly string[] = [
  "/health",
  "/status",
  "/peers",
  "/capabilities",
  "/kv",
  "/ts",
  "/tx",
  "/batch",
  "/watch",
  "/lease",
  "/lock",
  "/index",
  "/vector",
  "/vlog",
  "/certs",
  "/sql",
  "/snapshot",
  "/drain",
  "/membership",
  "/v1",
  "/users",
  "/groups",
  "/invitations",
  "/roles",
  "/permissions",
  "/tenants",
  "/audit",
  "/barrier",
  "/ceremony",
  "/authfactor",
  "/databases",
  "/seal",
  "/collection",
  "/cluster",
  "/rebalance",
  "/backup",
  "/metrics",
  "/admin",
];

// isApiPath reports whether pathname is an API path: it equals a prefix or
// continues it with a path segment. Matching whole segments keeps app assets
// such as /index.html out of the API space.
export function isApiPath(pathname: string): boolean {
  return API_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
