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
 * Returns the text to show for a failed request: the server's own error
 * text when the response body carries one, else the error message, else
 * the fallback.
 */
export function errorText(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) {
    return typeof err === "string" && err !== "" ? err : fallback;
  }
  const cause = (err as { cause?: unknown }).cause;
  if (cause instanceof Error && cause.message.trim() !== "") {
    const body = cause.message.trim();
    try {
      const parsed: unknown = JSON.parse(body);
      if (parsed !== null && typeof parsed === "object") {
        const obj = parsed as Record<string, unknown>;
        for (const key of ["error", "message", "detail"]) {
          const v = obj[key];
          if (typeof v === "string" && v !== "") {
            return v;
          }
        }
      }
    } catch {
      // Not JSON: the body is the server's text.
    }
    return body;
  }
  return err.message !== "" ? err.message : fallback;
}
