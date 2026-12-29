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

/** The protocols the user chose for the new database. */
export interface ProtocolChoice {
  readonly mysql: boolean;
  readonly postgresql: boolean;
  readonly etcd: boolean;
}

/** Why the database is not created with this choice, or "" when the server serves all of it. */
export function choiceRefusal(choice: ProtocolChoice, answer: ProtocolAnswer): string {
  const unserved: string[] = [];
  if (choice.mysql && answer.sql.mysql === false) unserved.push("MySQL");
  if (choice.postgresql && answer.sql.postgresql === false) unserved.push("PostgreSQL");
  if (choice.etcd && !answer.etcd && answer.error === "") unserved.push("etcd");
  if (unserved.length > 0) {
    return `The database was not created: this server does not support ${unserved.join(" and ")}.`;
  }
  if (choice.etcd && !answer.etcd) {
    return `The database was not created: etcd is selected and the server's capabilities could not be read: ${answer.error}`;
  }
  return "";
}

export class CapabilityRequest {
  #latest: { readonly server: string; readonly answer: Promise<ProtocolAnswer> } | null = null;

  /**
   * Asks `server` for a visit of the Protocols step; `onAnswer` runs only
   * while that visit is the latest, and before anyone who waits on `answerOf`.
   */
  async ask(source: CapabilitySource, server: string, onAnswer: (answer: ProtocolAnswer) => void): Promise<void> {
    const visit = {
      server,
      answer: fetchAnswer(source).then((answer) => {
        if (visit === this.#latest) onAnswer(answer);
        return answer;
      }),
    };
    this.#latest = visit;
    await visit.answer;
  }

  /** What `server` serves: the answer of the latest visit, or a new one when that visit asked another server. */
  answerOf(source: CapabilitySource, server: string): Promise<ProtocolAnswer> {
    return this.#latest?.server === server ? this.#latest.answer : fetchAnswer(source);
  }
}

/** Why the database is not created with this choice, or "". The answer is waited for only when the choice needs it. */
export async function refusalBeforeCreate(
  request: CapabilityRequest,
  source: CapabilitySource,
  server: string,
  choice: ProtocolChoice,
): Promise<string> {
  if (!choice.mysql && !choice.postgresql && !choice.etcd) return "";
  return choiceRefusal(choice, await request.answerOf(source, server));
}

/** The one request of the wizard, which outlives the steps. */
export const wizardCapabilities = new CapabilityRequest();
