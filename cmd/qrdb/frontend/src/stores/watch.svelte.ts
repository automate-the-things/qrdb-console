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
 * Watch subscriptions state store.
 *
 * Manages active watch subscriptions and buffers incoming events for
 * display in the watch event log. A configurable maximum event count
 * prevents unbounded memory growth.
 */

import type { WatchHandle } from "@qrdb/sdk";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Represents a single active watch subscription. */
export interface ActiveWatch {
    /**
     * Local identifier, unique in this page. The server's own identifier is
     * not usable here: in the browser it is 0 until the first frame arrives.
     */
    readonly id: number;
    /** Database the watch reads. */
    readonly database: string;
    /** Key or key prefix being watched. */
    readonly key: string;
    /** Whether this watch matches keys by prefix. */
    readonly isPrefix: boolean;
}

/** A buffered watch event for UI display. */
export interface BufferedWatchEvent {
    /** Watch subscription that received this event. */
    readonly watchId: number;
    /** Unix timestamp in milliseconds when the event was received. */
    readonly timestamp: number;
    /** Event type string (e.g. "PUT", "DELETE"). */
    readonly type: string;
    /** Key affected by the event. */
    readonly key: string;
    /** New value after the event, if applicable. */
    readonly value?: string | undefined;
}

/** Shape of the reactive watch state. */
export interface WatchState {
    /** Currently active watch subscriptions. */
    watches: ActiveWatch[];
    /** Buffered events received across all active watches. */
    events: BufferedWatchEvent[];
    /** Maximum number of events to retain in the buffer. */
    maxEvents: number;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/** Reactive watch state. */
export const watchStore: WatchState = $state({
    watches: [] as ActiveWatch[],
    events: [] as BufferedWatchEvent[],
    maxEvents: 1000,
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Handles of the active watches by local id. They live here, not in the
 * view, so a watch can be cancelled after its tab was left.
 */
const handles = new Map<number, WatchHandle>();

let lastWatchId = 0;

/**
 * Registers a started watch and returns its local id.
 *
 * @param handle - The handle the SDK returned for the watch.
 * @param watch  - What the watch reads.
 */
export function addWatch(handle: WatchHandle, watch: Omit<ActiveWatch, "id">): number {
    const id = ++lastWatchId;
    handles.set(id, handle);
    watchStore.watches = [...watchStore.watches, { id, ...watch }];
    return id;
}

/** Stops tracking a watch; returns its handle, or undefined if it is gone. */
function takeWatch(id: number): WatchHandle | undefined {
    const handle = handles.get(id);
    handles.delete(id);
    watchStore.watches = watchStore.watches.filter((w) => w.id !== id);
    return handle;
}

/**
 * Cancels an active watch for the user. Rejects when the server could not be
 * told; the watch is no longer listed either way.
 *
 * @param id - Local id of the watch.
 */
export async function cancelWatch(id: number): Promise<void> {
    await takeWatch(id)?.cancel();
}

/** Cancels every active watch; rejects with the first failure. */
export async function cancelAllWatches(): Promise<void> {
    await Promise.all([...handles.keys()].map(cancelWatch));
}

/**
 * Drops a watch the server ended. Returns false when it was no longer active:
 * the user cancelled it, or its end was already handled.
 *
 * @param id - Local id of the watch.
 */
export function endWatch(id: number): boolean {
    const handle = takeWatch(id);
    if (handle === undefined) return false;
    // Only unsubscribes: the server's side is gone, so a refusal says nothing.
    handle.cancel().catch(() => undefined);
    return true;
}

/**
 * Appends incoming events to the event buffer, trimming from the front
 * when the buffer exceeds `maxEvents`.
 *
 * @param watchId - Watch subscription that received the events.
 * @param events  - Raw events to buffer.
 */
export function pushEvents(
    watchId: number,
    events: ReadonlyArray<{ readonly type: string; readonly key: string; readonly value?: string }>,
): void {
    const now = Date.now();
    const buffered: BufferedWatchEvent[] = events.map((e) => ({
        watchId,
        timestamp: now,
        type: e.type,
        key: e.key,
        value: e.value,
    }));

    const combined = [...watchStore.events, ...buffered];

    // Trim oldest events when the buffer exceeds the configured maximum.
    if (combined.length > watchStore.maxEvents) {
        watchStore.events = combined.slice(combined.length - watchStore.maxEvents);
    } else {
        watchStore.events = combined;
    }
}

/** Clears all buffered events while leaving active watches intact. */
export function clearEvents(): void {
    watchStore.events = [];
}
