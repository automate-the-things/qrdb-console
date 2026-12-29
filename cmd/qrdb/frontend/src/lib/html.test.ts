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

// Unit tests for escapeHtml and the RAG documents table's metadata column,
// whose render() output DataTableCell places with {@html}.
// Run with `make test` (Playwright's unit tier, playwright.unit.config.ts).

import { test } from "@playwright/test";
import assert from "node:assert/strict";
import { escapeHtml, html } from "./html.ts";
import { renderMetadata } from "../views/user/rag-metadata.ts";

test("escapeHtml escapes every character that can open markup or an attribute", () => {
  assert.equal(
    escapeHtml(`<img src=x onerror="alert('1')">&`),
    "&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;",
  );
});

test("escapeHtml leaves plain text unchanged", () => {
  assert.equal(escapeHtml("tenant-a / doc 42"), "tenant-a / doc 42");
});

test("html keeps its literal markup and escapes every interpolated value", () => {
  const name = `<b onclick="x()">it's</b>`;
  assert.equal(
    html`<span class="badge">${name}</span>`,
    '<span class="badge">&lt;b onclick=&quot;x()&quot;&gt;it&#39;s&lt;/b&gt;</span>',
  );
});

test("html renders null and undefined as nothing and other values as text", () => {
  assert.equal(html`${null}|${undefined}|${42}|${false}`, "||42|false");
  assert.equal(html``, "");
});

test("a document's metadata renders as text, never as markup", () => {
  const html = renderMetadata({ title: "<script>alert(1)</script>" });
  assert.ok(!html.includes("<script>"), html);
  assert.equal(html, "{&quot;title&quot;:&quot;&lt;script&gt;alert(1)&lt;/script&gt;&quot;}");
});

test("empty or absent metadata renders as nothing", () => {
  assert.equal(renderMetadata({}), "");
  assert.equal(renderMetadata(undefined), "");
  assert.equal(renderMetadata(null), "");
});
