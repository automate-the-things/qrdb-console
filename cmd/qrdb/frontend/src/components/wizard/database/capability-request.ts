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
 * The database wizard's capability request. The Protocols step asks on every
 * visit; only the answer of its latest visit counts.
 */

import type { CapabilitiesResponse } from "@qrdb/sdk";
import { sqlCapabilities, SQL_UNREPORTED, type SqlCapabilities } from "../../../lib/sqlCapabilities.ts";
import { errorMessage } from "../../database/settings-validation.ts";

/** The part of the SDK's admin client the request needs. */
export interface CapabilitySource {
  capabilities(): Promise<CapabilitiesResponse>;
}

/** What the server serves. A refused call has no etcd and no SQL flags. */
export interface ProtocolAnswer {
  readonly etcd: boolean;
  readonly sql: SqlCapabilities;
  /** Why the call failed, or "" when the server answered. */
  readonly error: string;
}

async function fetchAnswer(source: CapabilitySource): Promise<ProtocolAnswer> {
  try {
    const caps = await source.capabilities();
    return { etcd: caps.etcd === true, sql: sqlCapabilities(caps), error: "" };
  } catch (err: unknown) {
    return { etcd: false, sql: SQL_UNREPORTED, error: errorMessage(err, "the capabilities call failed") };
  }
}

export class CapabilityRequest {
  #visit = 0;

  /** Asks for a visit of the Protocols step; `onAnswer` runs only while that visit is the latest. */
  async ask(source: CapabilitySource, onAnswer: (answer: ProtocolAnswer) => void): Promise<void> {
    const visit = ++this.#visit;
    const answer = await fetchAnswer(source);
    if (visit === this.#visit) onAnswer(answer);
  }
}

/** The one request of the wizard, which outlives the steps. */
export const wizardCapabilities = new CapabilityRequest();
