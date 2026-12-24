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
 * Seal status state store.
 *
 * Tracks whether the QRDB server's encryption barrier is sealed or unsealed,
 * the Shamir share progress during an unseal ceremony, and whether
 * background polling is active.
 */

import type { SealStatus, OfficerStatus } from '@qrdb/sdk';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Shape of the reactive seal state. */
export interface SealState {
    /** Whether the server's encryption barrier is currently sealed. */
    sealed: boolean;
    /** Whether the seal subsystem has been initialized (bootstrap complete). */
    initialized: boolean;
    /**
     * Active sealing strategy: "none", "passphrase", or "shamir". Empty before
     * initialization. Drives whether the unseal UI prompts for a passphrase or
     * for Shamir key shares.
     */
    strategy: string;
    /**
     * True when the node runs with seal.enabled: false: protection "none"
     * that can never be sealed or have encryption enabled in place.
     */
    sealDisabled: boolean;
    /** Number of Shamir shares provided toward the current unseal ceremony. */
    sharesProvided: number;
    /** Number of Shamir shares required to unseal (M in M-of-N). */
    sharesRequired: number;
    /** Total number of Shamir shares generated (N in M-of-N). */
    sharesTotal: number;
    /** Whether background seal status polling is active. */
    polling: boolean;
    /**
     * Registered Security Officers for the system Shamir barrier.
     * Populated by listOfficers() and refreshed after registrations.
     */
    officers: OfficerStatus[];
    /** Whether officer list is currently being fetched. */
    officersLoading: boolean;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/** Reactive seal state. */
export const sealStore: SealState = $state({
    sealed: true,
    initialized: false,
    strategy: "",
    sealDisabled: false,
    sharesProvided: 0,
    sharesRequired: 0,
    sharesTotal: 0,
    polling: false,
    officers: [],
    officersLoading: false,
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Updates the seal store from a server-provided SealStatus response.
 *
 * @param status - The seal status returned by `SealClient.status()`.
 */
export function updateSealStatus(status: SealStatus): void {
    sealStore.sealed = status.sealed;
    sealStore.strategy = status.strategy ?? "";
    sealStore.sealDisabled = status.sealDisabled === true;
    sealStore.sharesProvided = status.sharesProvided;
    sealStore.sharesRequired = status.sharesRequired;
    sealStore.sharesTotal = status.sharesTotal;

    // Trust the server's `initialized` field. The previous implementation
    // derived it from `sharesTotal > 0`, which falsely classified passphrase-
    // and none-mode barriers as "not initialized" because those modes have no
    // Shamir shares.
    sealStore.initialized = status.initialized;
}

/**
 * Replaces the officer list in the store with the latest server response.
 *
 * @param officers - Officer status records returned by listOfficers() or
 *   officerClaimStatus().
 */
export function updateOfficers(officers: OfficerStatus[]): void {
    sealStore.officers = officers;
}

/**
 * Sets the officer loading flag. Used to drive spinner state in the
 * Security Officers panel while a fetch is in flight.
 *
 * @param loading - true while the fetch is outstanding, false on completion.
 */
export function setOfficersLoading(loading: boolean): void {
    sealStore.officersLoading = loading;
}
