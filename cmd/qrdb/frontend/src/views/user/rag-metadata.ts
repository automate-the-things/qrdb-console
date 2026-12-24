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

import { html, type SafeHtml } from "../../lib/html.ts";

/**
 * renderMetadata is the RAG documents table's metadata column: the
 * document's metadata as JSON, escaped, because DataTableCell places a
 * column's render() output as markup and the metadata is user-supplied.
 */
export function renderMetadata(value: unknown): SafeHtml {
  return value && Object.keys(value as object).length > 0 ? html`${JSON.stringify(value)}` : html``;
}
