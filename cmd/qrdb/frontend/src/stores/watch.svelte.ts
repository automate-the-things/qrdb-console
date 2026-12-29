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
    /** Connection profile the watch was started under: another server can have the same database name. */
    readonly profileId: string;
    /** Database the watch reads. */
    readonly database: string;
    /** Key or key prefix being watched. */
    readonly key: string;
    /** Whether this watch matches keys by prefix. */
    readonly isPrefix: boolean;
    /** Why the last cancellation failed; the watch can be cancelled again. */
    readonly error?: string | undefined;
}

/** A buffered watch event for UI display. */
export interface BufferedWatchEvent {
    /** Watch subscription that received this event. */
    readonly watchId: number;
    /** Connection profile of that watch. */
    readonly profileId: string;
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
    /** Currently active watch subscriptions of every connection profile. */
    watches: ActiveWatch[];
    /** Buffered events received across all active watches. */
    events: BufferedWatchEvent[];
    /** Maximum number of events to retain for each connection profile. */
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

/** The cancellations the user asked for that have no answer yet, by local id. */
const cancelling = new Map<number, Promise<void>>();

let lastWatchId = 0;

/** The deleted connection profiles. An id is random, so it never comes back. */
const forgotten = new Set<string>();

/**
 * Registers a started watch and returns its local id. A watch whose profile
 * was deleted while it started is cancelled at once: no view would list it.
 *
 * @param handle - The handle the SDK returned for the watch.
 * @param watch  - What the watch reads.
 */
export function addWatch(handle: WatchHandle, watch: Omit<ActiveWatch, "id" | "error">): number {
    const id = ++lastWatchId;
    handles.set(id, handle);
    watchStore.watches = [...watchStore.watches, { id, ...watch }];
    if (forgotten.has(watch.profileId)) void cancelWatch(id, watch.profileId).catch(() => undefined);
    return id;
}

/** The active watches started under a connection profile. */
export function watchesOf(profileId: string): ActiveWatch[] {
    return watchStore.watches.filter((w) => w.profileId === profileId);
}

/** The buffered events of a connection profile's watches. */
export function eventsOf(profileId: string): BufferedWatchEvent[] {
    return watchStore.events.filter((e) => e.profileId === profileId);
}

/** Stops tracking a watch; returns its handle, or undefined if it is gone. */
function takeWatch(id: number): WatchHandle | undefined {
    const handle = handles.get(id);
    handles.delete(id);
    watchStore.watches = watchStore.watches.filter((w) => w.id !== id);
    return handle;
}

/** Sets or clears the error a listed watch shows. */
function setWatchError(id: number, error: string | undefined): void {
    watchStore.watches = watchStore.watches.map((w) => (w.id === id ? { ...w, error } : w));
}

/** Whether a refused cancellation says that the watch no longer exists. */
function saysEnded(reason: string): boolean {
    return /\bwatch\b.*\b(not found|cancell?ed)\b/i.test(reason);
}

async function sendCancel(id: number, handle: WatchHandle): Promise<void> {
    setWatchError(id, undefined);
    try {
        await handle.cancel();
    } catch (err: unknown) {
        // Wails errors arrive as strings, not Error instances.
        const reason = err instanceof Error ? err.message : String(err);
        if (handles.has(id) && !saysEnded(reason)) {
            setWatchError(id, reason);
            throw err;
        }
    } finally {
        cancelling.delete(id);
    }
    takeWatch(id);
}

/**
 * Cancels an active watch for the user. The watch leaves the list when the
 * server confirms or says that it has ended. Any other refusal rejects: the
 * watch stays listed with the error and can be cancelled again.
 *
 * @param id        - Local id of the watch.
 * @param profileId - The active connection profile: a watch of another one is left alone.
 */
export function cancelWatch(id: number, profileId: string): Promise<void> {
    if (!watchesOf(profileId).some((w) => w.id === id)) return Promise.resolve();
    const handle = handles.get(id);
    if (handle === undefined) return Promise.resolve();
    const pending = cancelling.get(id);
    if (pending !== undefined) return pending;
    const sent = sendCancel(id, handle);
    cancelling.set(id, sent);
    return sent;
}

/** Cancels every active watch of a connection profile; rejects with the first failure. */
export async function cancelAllWatches(profileId: string): Promise<void> {
    await Promise.all(watchesOf(profileId).map((w) => cancelWatch(w.id, profileId)));
}

/**
 * Cancels the watches of a deleted connection profile and drops its events.
 * An event or a watch that still arrives for it is not kept.
 */
export function forgetWatches(profileId: string): void {
    forgotten.add(profileId);
    clearEvents(profileId);
    // No view lists them any more, so a refusal has no reader.
    void cancelAllWatches(profileId).catch(() => undefined);
}

/**
 * Drops a watch the server ended. Returns false when it was no longer active:
 * the user cancelled it or is cancelling it, or its end was already handled.
 *
 * @param id - Local id of the watch.
 */
export function endWatch(id: number): boolean {
    const handle = takeWatch(id);
    if (handle === undefined) return false;
    // The user's own cancellation is under way: its end is no news.
    if (cancelling.has(id)) return false;
    // Only unsubscribes: the server's side is gone, so a refusal says nothing.
    handle.cancel().catch(() => undefined);
    return true;
}

/**
 * Appends incoming events to the event buffer. When its connection profile
 * has more than `maxEvents`, the oldest events of that profile are dropped.
 * Events of a deleted profile are not kept.
 *
 * @param watchId   - Watch subscription that received the events.
 * @param events    - Raw events to buffer.
 * @param profileId - Connection profile the watch was started under.
 */
export function pushEvents(
    watchId: number,
    events: ReadonlyArray<{ readonly type: string; readonly key: string; readonly value?: string }>,
    profileId: string,
): void {
    if (forgotten.has(profileId)) return;
    const now = Date.now();
    const buffered: BufferedWatchEvent[] = events.map((e) => ({
        watchId,
        profileId,
        timestamp: now,
        type: e.type,
        key: e.key,
        value: e.value,
    }));

    const combined = [...watchStore.events, ...buffered];

    const own = combined.filter((e) => e.profileId === profileId).length;
    let excess = own - watchStore.maxEvents;
    watchStore.events =
        excess > 0 ? combined.filter((e) => e.profileId !== profileId || excess-- <= 0) : combined;
}

/** Clears a connection profile's buffered events while leaving its active watches intact. */
export function clearEvents(profileId: string): void {
    watchStore.events = watchStore.events.filter((e) => e.profileId !== profileId);
}
