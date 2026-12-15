// Copyright 2026 Jeremy Hahn
// SPDX-License-Identifier: Apache-2.0

import { html, type SafeHtml } from "../../lib/html.ts";

/**
 * renderMetadata is the RAG documents table's metadata column: the
 * document's metadata as JSON, escaped, because DataTableCell places a
 * column's render() output as markup and the metadata is user-supplied.
 */
export function renderMetadata(value: unknown): SafeHtml {
  return value && Object.keys(value as object).length > 0 ? html`${JSON.stringify(value)}` : html``;
}
