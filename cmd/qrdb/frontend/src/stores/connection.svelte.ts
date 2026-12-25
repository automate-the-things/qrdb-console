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
 * Connection state store.
 *
 * Tracks the current transport connection lifecycle so that UI components
 * can react to connect/disconnect transitions and display transport details.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Supported transport identifiers. */
export type Transport = 'wails' | 'rest' | 'grpc' | 'unix';

/** Shape of the reactive connection state. */
export interface ConnectionState {
    /** Whether the client is currently connected to a QRDB server. */
    connected: boolean;
    /** Server address the client is connected to. */
    address: string;
    /** Active transport protocol identifier. */
    transport: string;
    /** Last connection error message, or null when healthy. */
    error: string | null;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/** Reactive connection state. */
export const connectionStore: ConnectionState = $state({
    connected: false,
    address: '',
    transport: '',
    error: null,
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Transitions the store to a connected state.
 *
 * @param address   - Server address that was connected to.
 * @param transport - Transport protocol that established the connection.
 */
export function setConnected(address: string, transport: string): void {
    connectionStore.connected = true;
    connectionStore.address = address;
    connectionStore.transport = transport;
    connectionStore.error = null;
}

/**
 * Transitions the store to a disconnected state.
 *
 * @param error - Optional error message describing why the connection was lost.
 */
export function setDisconnected(error?: string): void {
    connectionStore.connected = false;
    connectionStore.address = '';
    connectionStore.transport = '';
    connectionStore.error = error ?? null;
}
