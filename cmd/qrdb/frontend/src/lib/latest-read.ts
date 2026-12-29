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

/** Where a view keeps the state of one of its reads. */
export interface ReadState<T> {
  readonly loading: (loading: boolean) => void;
  readonly answer: (answer: T) => void;
  readonly failed: (err: unknown) => void;
}

/**
 * Makes a read whose calls can overlap: only the latest call writes its
 * answer, its error and its loading state. An answer to an earlier call can
 * be older than what a change made since has shown.
 *
 * @param read  - Asks the server.
 * @param state - Where the view keeps the answer.
 * @returns Reads once; settles when that read has ended, and never rejects.
 */
export function latestRead<T>(read: () => Promise<T>, state: ReadState<T>): () => Promise<void> {
  let calls = 0;
  return async () => {
    const call = ++calls;
    const isLatest = (): boolean => call === calls;
    state.loading(true);
    try {
      const answer = await read();
      if (isLatest()) state.answer(answer);
    } catch (err: unknown) {
      if (isLatest()) state.failed(err);
    } finally {
      if (isLatest()) state.loading(false);
    }
  };
}
