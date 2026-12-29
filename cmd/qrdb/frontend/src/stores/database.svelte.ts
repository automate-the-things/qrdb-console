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
 * Database selection state store.
 *
 * Manages the list of available databases and the currently selected
 * database. Shared between the sidebar (for list display) and the
 * workspace (for current database context).
 */

import type { DatabaseInfo } from "@qrdb/sdk";
import { withRetry } from "../lib/retry.ts";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Shape of the reactive database state. */
export interface DatabaseState {
    /** Available databases fetched from the server. */
    databases: DatabaseInfo[];
    /**
     * The connection profile whose server the list came from, or '' when no
     * list is loaded. In web mode one client serves every profile, so the
     * workspace mounts only once the list belongs to the active profile.
     */
    profileId: string;
    /**
     * The last list read from each server, by connection profile. The
     * navigation shows it while the server is not the active one.
     */
    kept: ReadonlyMap<string, readonly DatabaseInfo[]>;
    /** Currently selected database, or null if none. */
    selectedDatabase: DatabaseInfo | null;
    /** Whether the database list is being loaded. */
    loading: boolean;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/** Reactive database state. */
export const databaseStore: DatabaseState = $state({
    databases: [] as DatabaseInfo[],
    profileId: '',
    kept: new Map<string, readonly DatabaseInfo[]>(),
    selectedDatabase: null,
    loading: false,
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Replaces the database list with a new set of databases.
 *
 * @param databases - The full list of databases from the server.
 */
export function setDatabases(databases: DatabaseInfo[], profileId: string): void {
    databaseStore.databases = databases;
    databaseStore.profileId = profileId;
}

/**
 * Keeps the list a server answered with for the time it is not the active one.
 *
 * @param profileId - The connection profile of the server.
 * @param databases - The full list of databases from the server.
 */
export function keepDatabases(profileId: string, databases: readonly DatabaseInfo[]): void {
    databaseStore.kept = new Map(databaseStore.kept).set(profileId, databases);
}

/** How many databases were dropped on each server, by connection profile. */
const drops = new Map<string, number>();

/** Ends a list read whose server the client has left; it is never shown. */
class ServerLeft extends Error {}

/**
 * Reads a server's database list, with a retry of transient failures. An
 * answer to a request sent before a drop succeeded can still name the dropped
 * database, so it is not used: the list is read again.
 *
 * One client serves every server, and during a switch it already points to the
 * next one while the old profile is still the active one. So the connection is
 * compared before each request and before the answer is used.
 *
 * @param profileId - The connection profile the list is read under.
 * @param read      - Asks the server for its list.
 * @param mark      - Names the current connection; a new value means another one.
 * @returns The list, or null when the client has left the server.
 */
export async function readDatabases(
    profileId: string,
    read: () => Promise<DatabaseInfo[]>,
    mark: () => number,
): Promise<DatabaseInfo[] | null> {
    const askedOn = mark();
    const readHere = (): Promise<DatabaseInfo[]> =>
        mark() === askedOn ? read() : Promise.reject(new ServerLeft());
    try {
        for (;;) {
            const dropsBefore = drops.get(profileId);
            const databases = await withRetry(readHere);
            if (mark() !== askedOn) return null;
            if (drops.get(profileId) === dropsBefore) return databases;
        }
    } catch (err: unknown) {
        if (mark() !== askedOn) return null;
        throw err;
    }
}

/**
 * Whether the list is still the one of the server a request went to: another
 * server can have a database of the same name, so a late answer must be
 * checked before it changes the list.
 *
 * @param profileId - The connection profile the request was sent under.
 */
export function listBelongsTo(profileId: string): boolean {
    return databaseStore.profileId === profileId;
}

/**
 * Drops the loaded list and the selection: the list belonged to a profile
 * that is no longer active.
 */
export function clearDatabases(): void {
    databaseStore.databases = [];
    databaseStore.profileId = '';
    databaseStore.selectedDatabase = null;
}

/**
 * Selects a database for the workspace view.
 *
 * @param database - The database to select.
 */
export function selectDatabase(database: DatabaseInfo): void {
    databaseStore.selectedDatabase = database;
}

/**
 * Replaces a single database entry in the list (matched by name) with an
 * updated snapshot, keeping selectedDatabase in sync when it is the same
 * database. Used after server-side mutations that change database metadata
 * (e.g. enabling a SQL wire protocol) so every consumer deriving from the
 * store — such as the workspace tab bar gating the SQL Browser tab — reacts
 * immediately instead of waiting for a full list reload.
 *
 * @param database - The updated database snapshot from the server.
 */
export function updateDatabase(database: DatabaseInfo): void {
    databaseStore.databases = databaseStore.databases.map((d) =>
        d.name === database.name ? database : d,
    );
    if (databaseStore.selectedDatabase?.name === database.name) {
        databaseStore.selectedDatabase = database;
    }
}

/**
 * Takes over the answer to a scale change: only the replication factor. Every
 * other field keeps what a change made during the request has set.
 *
 * @param name     - The scaled database.
 * @param replicas - Its new replication factor.
 */
export function setReplicas(name: string, replicas: number): void {
    const current = databaseStore.databases.find((d) => d.name === name);
    if (current !== undefined) updateDatabase({ ...current, replicas });
}

/**
 * Removes a dropped database from what is kept of its server and, while the
 * list is that server's, from the list and the selection. A list request that
 * is still open is read again (readDatabases).
 *
 * @param name      - The name of the database the server dropped.
 * @param profileId - The connection profile the drop was sent under.
 */
export function removeDatabase(name: string, profileId: string): void {
    drops.set(profileId, (drops.get(profileId) ?? 0) + 1);
    const kept = databaseStore.kept.get(profileId);
    if (kept !== undefined) {
        keepDatabases(profileId, kept.filter((d) => d.name !== name));
    }
    if (!listBelongsTo(profileId)) return;
    databaseStore.databases = databaseStore.databases.filter((d) => d.name !== name);
    if (databaseStore.selectedDatabase?.name === name) {
        databaseStore.selectedDatabase = null;
    }
}

/** Clears the current database selection. */
export function clearSelection(): void {
    databaseStore.selectedDatabase = null;
}

/**
 * Sets the loading state for the database list.
 *
 * @param loading - Whether databases are currently being fetched.
 */
export function setLoading(loading: boolean): void {
    databaseStore.loading = loading;
}
