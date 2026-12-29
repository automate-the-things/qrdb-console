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

import { sendOnConnection } from "../../lib/connection-batch.ts";
import type { BatchAnswer } from "../../lib/connection-batch.ts";
import type { CollectionClient } from "./types.ts";

/** A collection of one database. */
export interface CollectionPlace {
  readonly database: string;
  readonly collection: string;
}

/** Where listed documents came from. */
export interface DocumentsSource extends CollectionPlace {
  /** The connection mark taken when the list was asked for. */
  readonly loadedOn: number;
}

/** Stands for the connection mark once the page shows something else; no mark is negative. */
const ELSEWHERE = -1;

/**
 * Deletes documents where they were listed. Once the connection, the database
 * or the collection is another one, nothing more is sent.
 *
 * @param collections - The client the documents were listed with.
 * @param ids         - The confirmed documents.
 * @param source      - Where the documents were listed.
 * @param shown       - What the page shows now, or null once it is closed.
 * @param mark        - Names the current connection.
 */
export function deleteDocuments(
  collections: Pick<CollectionClient, "deleteDocument">,
  ids: readonly string[],
  source: DocumentsSource,
  shown: () => CollectionPlace | null,
  mark: () => number,
): Promise<BatchAnswer<string>> {
  const markHere = (): number => {
    const now = shown();
    return now?.database === source.database && now.collection === source.collection ? mark() : ELSEWHERE;
  };
  return sendOnConnection(ids, source.loadedOn, markHere, (id) =>
    collections.deleteDocument(source.database, source.collection, id),
  );
}

/** What the page says about a finished bulk delete. */
export function bulkDeleteMessage(answer: BatchAnswer<string>): { level: "success" | "warning"; text: string } {
  const done = answer.done.length;
  const failed = answer.failed.length;
  const notSent = answer.notSent.length;
  if (notSent > 0) {
    const refused = failed > 0 ? `${failed} failed, ` : "";
    return {
      level: "warning",
      text: `Delete stopped because the server, database or collection changed: ${done} deleted, ${refused}${notSent} not deleted.`,
    };
  }
  if (failed > 0) return { level: "warning", text: `Deleted ${done}, failed ${failed}.` };
  return { level: "success", text: `Deleted ${done} documents.` };
}
