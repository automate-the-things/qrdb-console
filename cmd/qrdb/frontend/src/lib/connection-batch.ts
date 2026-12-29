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

/** What became of the items of one confirmed batch. */
export interface BatchAnswer<T> {
  readonly done: T[];
  readonly failed: T[];
  /** The items never sent, because the connection changed before their turn. */
  readonly notSent: T[];
  /** Whether the connection is no longer the one the items were loaded from. */
  readonly connectionChanged: boolean;
}

/**
 * Sends one write per item, one after the other, on the connection the items
 * were loaded from. One client serves every server, so the connection is
 * checked before each write: once it changed, nothing more is sent.
 *
 * @param items    - The confirmed items.
 * @param loadedOn - The mark taken when the request for the items was sent. The
 *                   mark of the confirmation is too late: a switch raises it
 *                   while the page still shows the other server's items.
 * @param mark     - Names the current connection; a new value means another one.
 * @param send     - Sends the write of one item.
 */
export async function sendOnConnection<T>(
  items: readonly T[],
  loadedOn: number,
  mark: () => number,
  send: (item: T) => Promise<unknown>,
): Promise<BatchAnswer<T>> {
  const done: T[] = [];
  const failed: T[] = [];
  for (const item of items) {
    if (mark() !== loadedOn) break;
    try {
      await send(item);
      done.push(item);
    } catch {
      failed.push(item);
    }
  }
  return { done, failed, notSent: items.slice(done.length + failed.length), connectionChanged: mark() !== loadedOn };
}
