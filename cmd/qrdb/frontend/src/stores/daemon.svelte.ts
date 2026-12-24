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
 * Daemon state store.
 *
 * Tracks the qrdbd daemon process lifecycle: running status, PID, log file
 * path, recent log output, and operation-in-progress / error state.
 */

import type { DaemonStatus } from '@qrdb/sdk';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Shape of the reactive daemon state. */
export interface DaemonState {
    /** Whether the daemon is running. */
    running: boolean;
    /** Daemon process ID when running. */
    pid: number | null;
    /** Path to the daemon log file. */
    logFile: string | null;
    /** Recent daemon logs. */
    logs: string;
    /** Whether a daemon operation is in progress. */
    loading: boolean;
    /** Most recent error message, if any. */
    error: string | null;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/** Reactive daemon state. */
export const daemonStore: DaemonState = $state({
    running: false,
    pid: null,
    logFile: null,
    logs: '',
    loading: false,
    error: null,
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Updates the daemon store from a server-provided DaemonStatus response.
 *
 * @param status - The status returned by `DaemonClient.daemonStatus()`.
 */
export function updateStatus(status: DaemonStatus): void {
    daemonStore.running = status.running;
    daemonStore.pid = status.pid ?? null;
    daemonStore.logFile = status.logFile ?? null;
}

/**
 * Replaces the current log content in the store.
 *
 * @param logs - Raw log text from `DaemonClient.daemonLogs()`.
 */
export function setLogs(logs: string): void {
    daemonStore.logs = logs;
}

/**
 * Sets the loading flag, indicating an operation is in progress.
 *
 * @param loading - Whether an operation is currently running.
 */
export function setLoading(loading: boolean): void {
    daemonStore.loading = loading;
}

/**
 * Sets the most recent error message.
 *
 * @param error - Error message string, or null to clear.
 */
export function setError(error: string | null): void {
    daemonStore.error = error;
}

/** Clears the current error message. */
export function clearError(): void {
    daemonStore.error = null;
}
