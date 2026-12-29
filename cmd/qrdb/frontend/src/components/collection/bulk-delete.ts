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

/** The connection mark while the page still shows the source's collection, else ELSEWHERE. */
function markAt(source: CollectionPlace, shown: () => CollectionPlace | null, mark: () => number): number {
  const now = shown();
  return now?.database === source.database && now.collection === source.collection ? mark() : ELSEWHERE;
}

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
  return sendOnConnection(
    ids,
    source.loadedOn,
    () => markAt(source, shown, mark),
    (id) => collections.deleteDocument(source.database, source.collection, id),
  );
}

/** What became of one confirmed delete the server did not refuse. */
export interface DeleteAnswer {
  /** Whether the delete was sent. */
  readonly sent: boolean;
  /** Whether the page no longer shows what the document was loaded from. */
  readonly connectionChanged: boolean;
}

/**
 * Deletes one document where it was loaded, or sends nothing once the
 * connection, the database or the collection is another one. Rejects with the
 * server's own error.
 */
export async function deleteDocument(
  collections: Pick<CollectionClient, "deleteDocument">,
  id: string,
  source: DocumentsSource,
  shown: () => CollectionPlace | null,
  mark: () => number,
): Promise<DeleteAnswer> {
  const changed = (): boolean => markAt(source, shown, mark) !== source.loadedOn;
  if (changed()) return { sent: false, connectionChanged: true };
  await collections.deleteDocument(source.database, source.collection, id);
  return { sent: true, connectionChanged: changed() };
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
