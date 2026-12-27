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

/** One document collection as the collection API lists it. */
export interface CollectionInfo {
  name: string;
  database: string;
  id_strategy: string;
  field_hash?: string;
  schema?: Record<string, string>;
  document_count: number;
  created_at: string;
}

/** One stored document. */
export interface DocumentResponse {
  id: string;
  document: Record<string, unknown>;
}

/**
 * The collection operations the pages use. Matches the SDK's
 * CollectionClient so the client's collection field casts through safely.
 */
export interface CollectionClient {
  list(database: string): Promise<CollectionInfo[]>;
  create(req: { database: string; name: string; id_strategy: string; field_hash?: string }): Promise<CollectionInfo>;
  drop(database: string, name: string): Promise<void>;
  listDocuments(req: {
    database: string;
    collection: string;
    page_size?: number;
    page_token?: string;
  }): Promise<{ documents: DocumentResponse[]; next_page_token?: string; total_count?: number }>;
  insertDocument(req: { database: string; collection: string; document: Record<string, unknown> }): Promise<{ id: string }>;
  getDocument(database: string, collection: string, id: string): Promise<DocumentResponse>;
  updateDocument(req: { database: string; collection: string; id: string; document: Record<string, unknown> }): Promise<void>;
  deleteDocument(database: string, collection: string, id: string): Promise<void>;
  get(database: string, name: string): Promise<CollectionInfo>;
}

/**
 * The document ID in an index key, or null when the key names no document of
 * the collection. The server writes "__col:{database}:{collection}#{version}/{id}",
 * and "__col:{database}:{collection}/{id}" for a document without a version.
 */
export function documentIdInKey(key: string, database: string, collection: string): string | null {
  const prefix = `__col:${database}:${collection}`;
  if (!key.startsWith(prefix)) return null;
  return /^(?:#\d+)?\/(.+)$/s.exec(key.slice(prefix.length))?.[1] ?? null;
}

/** Sheet names under ?sheet=, all prefixed "coll-". */
export const COLL_SHEETS = "coll-";
export const CREATE_COLLECTION_SHEET = "coll-create";
export const INSERT_DOC_SHEET = "coll-doc-new";
/** The edit sheet names its document: coll-doc-edit-<collection>/<id>. */
export const EDIT_DOC_PREFIX = "coll-doc-edit-";
/** Followed by "{collection}/{id}". */
export const DOC_SHEET = "coll-document-";
export const CREATE_INDEX_SHEET = "coll-index-create";
