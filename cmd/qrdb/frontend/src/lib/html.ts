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
 * escapeHtml returns text safe to place in HTML markup: a DataTable column's
 * render() returns markup ({@html} in DataTableCell), so any data it
 * interpolates goes through here first.
 */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

declare const safeHtmlBrand: unique symbol;

/**
 * SafeHtml is markup whose every interpolated value has been escaped. A
 * DataTable column's render() must return it, so a plain string, which may
 * carry unescaped data, does not type-check there: build it with html``.
 */
export type SafeHtml = string & { readonly [safeHtmlBrand]: true };

/**
 * html is a template tag that returns SafeHtml: the literal parts are the
 * author's markup and stay as written, and every interpolated value is
 * escaped with escapeHtml (null and undefined render as nothing).
 */
export function html(strings: TemplateStringsArray, ...values: readonly unknown[]): SafeHtml {
  let out = strings[0] ?? "";
  values.forEach((value, i) => {
    out += escapeHtml(value == null ? "" : String(value)) + (strings[i + 1] ?? "");
  });
  return out as SafeHtml;
}
