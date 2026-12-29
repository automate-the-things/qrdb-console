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

import type { Client } from "@qrdb/sdk";
import { errorStatus } from "./embeddingService.ts";

/** The text of an error that says the server has no verifiable-log service. */
const ABSENT_TEXT = /must not be nil|\b501\b|not implemented/i;

/**
 * Reports whether err says the server has no verifiable-log service: a REST
 * 501 Not Implemented, the SDK's NotImplementedError, or the desktop
 * binding's embedded NilServiceError ("embedded: <service> must not be nil").
 * The text of an error counts only when it carries no status, in a field or in
 * its own place in the text (see {@link errorStatus}): a 500 that mentions
 * entry 501 is a failure of a service that is there.
 * Any other failure (a refusal, a network error) leaves the service present,
 * so the view can show it.
 */
export function isLogServiceAbsent(err: unknown): boolean {
  let msg = "";
  if (typeof err === "string") {
    msg = err;
  } else if (typeof err === "object" && err !== null) {
    const e = err as { name?: unknown; message?: unknown };
    if (e.name === "NotImplementedError" || e.name === "NilServiceError") return true;
    if (typeof e.message === "string") msg = e.message;
  }
  const status = errorStatus(err);
  return status !== 0 ? status === 501 : ABSENT_TEXT.test(msg);
}

/**
 * Asks the server for the database's logs and reports whether it has a
 * verifiable-log service. Only an answer that says the service is absent
 * (see {@link isLogServiceAbsent}) reports false.
 */
export async function probeLogService(client: Client): Promise<boolean> {
  try {
    await client.vlog.list();
    return true;
  } catch (err) {
    return !isLogServiceAbsent(err);
  }
}
