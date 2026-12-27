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
 * Database creation wizard state store.
 *
 * Implements a dynamic step-based state machine for creating new databases.
 * The step sequence adapts based on the selected database mode (embedded vs
 * remote), skipping irrelevant configuration steps.
 */

import type { SealMode, EmbeddedSealConfig } from '@qrdb/sdk';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** All possible step identifiers in the database creation wizard. */
export type DatabaseWizardStep =
    | 'name'
    | 'mode'
    | 'storage'
    | 'raft'
    | 'connection'
    | 'sql'
    | 'barrier'
    | 'summary'
    | 'creating'
    | 'holders'
    | 'complete';

/** Whether the database is embedded locally or connects to a remote server. */
export type DatabaseMode = 'embedded' | 'remote';

/** The type of data engine powering the database. */
export type EngineType = 'kv' | 'timeseries' | 'vector';

/**
 * Storage backend of the database. `raft` (the wire value of
 * `database.BackendRaft`) is offered on a raft-mode server only: it is the
 * backend whose database is a replicated Raft group, and the only one the
 * server lets serve the etcd protocol.
 */
export type StorageBackend = 'memory' | 'file' | 'pebble' | 'raft';

/** The etcd listen address the wizard proposes, the CLI's documented default. */
export const defaultEtcdListenAddr = 'localhost:2379';

/**
 * Cluster mode of a raft-backend database. The server refuses any other on
 * that backend, and the setting itself on every other backend.
 */
export type RaftClusterMode = 'local' | 'distributed';

/** Raft settings of a raft-backend database, set by the Raft step. */
export interface DatabaseRaftConfig {
    clusterMode: RaftClusterMode;
    replicaId: number;
    raftAddress: string;
    peers: string[];
    localNodeCount: number;
}

/** Remote connection configuration. */
export interface DatabaseConnectionConfig {
    transport: string;
    address: string;
    caFile: string;
    certFile: string;
    keyFile: string;
}

/** Shape of the reactive database wizard state. */
export interface DatabaseWizardState {
    /** Current active step in the wizard flow. */
    currentStep: DatabaseWizardStep;
    /** Database name (lowercase alphanumeric + hyphens). */
    name: string;
    /** Engine type: kv, timeseries, or vector. */
    engine: EngineType;
    /** Embedded or remote mode (inherited from the active connection). */
    mode: DatabaseMode;
    /** Server topology mode (set by MainApp before opening the wizard). */
    serverMode: 'standalone' | 'raft';
    /** Storage backend (embedded only). */
    backend: StorageBackend;
    /** Custom data directory (embedded file/pebble only, empty = default). */
    dataDir: string;
    /** Raft settings (raft backend only, null until the Raft step sets them). */
    raftConfig: DatabaseRaftConfig | null;
    /**
     * Replication factor for a dedicated-raft database (voting replicas per
     * group). Bounded by the tenant's replica quota and the cluster size.
     * Defaults to 1 (single replica).
     */
    replicas: number;
    /**
     * Whether to enable per-database WAL encryption under the tenant's own key.
     * Only honoured for the raft backend; requires the `allow_dedicated_wal`
     * entitlement and the `max_dedicated_wal_groups` quota. Defaults to false.
     */
    dedicatedWal: boolean;
    /** Remote connection configuration (remote only, null when not applicable). */
    connectionConfig: DatabaseConnectionConfig | null;
    /** Whether MySQL wire protocol is enabled. */
    sqlMySQL: boolean;
    /** Whether PostgreSQL wire protocol is enabled. */
    sqlPostgreSQL: boolean;
    /** Whether etcd API compatibility is enabled (Raft databases only). */
    etcdEnabled: boolean;
    /** The address the database's etcd listener binds (host:port). */
    etcdListenAddr: string;
    /** The client URLs the etcd listener advertises; empty for none. */
    etcdAdvertiseUrls: string[];
    /** Whether the per-database encryption barrier is enabled. */
    barrierEnabled: boolean;
    /** Seal mode for the per-database barrier. */
    sealMode: SealMode;
    /** Seal configuration (shamir shares, etc.). */
    sealConfig: EmbeddedSealConfig;
    /**
     * The barrier passphrase, held only from the barrier step until the
     * create request is built: `takeBarrierPassphrase` hands it to the
     * request and clears it, and `resetDatabaseWizard` (cancel) clears it.
     * Never persisted, logged or displayed.
     */
    barrierPassphrase: string;
}

// ---------------------------------------------------------------------------
// Step sequences
// ---------------------------------------------------------------------------

/** Step sequence without the Raft step. */
const standaloneSteps: readonly DatabaseWizardStep[] = [
    'name',
    'storage',
    'sql',
    'barrier',
    'summary',
    'creating',
    'holders',
    'complete',
] as const;

/** Step sequence for a raft-backend database on a Raft server. */
const raftSteps: readonly DatabaseWizardStep[] = [
    'name',
    'storage',
    'raft',
    'sql',
    'barrier',
    'summary',
    'creating',
    'holders',
    'complete',
] as const;

/**
 * Whether the wizard is creating a Shamir database, whose share holders the
 * `holders` step enrols after the create.
 */
export function isShamirDatabase(): boolean {
    return dbWizardStore.barrierEnabled && dbWizardStore.sealMode === 'shamir';
}

/**
 * Returns the active step sequence. The Raft step is part of it only when the
 * chosen backend is Raft on a Raft server: the server uses its settings for no
 * other database. The server mode is stored on the wizard state itself (set
 * by MainApp before opening the wizard). The
 * `holders` step is part of the sequence only for a Shamir database.
 */
export function activeSteps(): readonly DatabaseWizardStep[] {
    const asksRaft = dbWizardStore.serverMode === 'raft' && dbWizardStore.backend === 'raft';
    const steps = asksRaft ? raftSteps : standaloneSteps;
    return isShamirDatabase() ? steps : steps.filter((s) => s !== 'holders');
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/** Default seal configuration values. */
const defaultSealConfig: EmbeddedSealConfig = {
    mode: 'passphrase',
    sharesRequired: 3,
    sharesTotal: 5,
};

/** Reactive database wizard state. */
export const dbWizardStore: DatabaseWizardState = $state({
    currentStep: 'name',
    name: '',
    engine: 'kv',
    mode: 'embedded',
    serverMode: 'standalone',
    backend: 'pebble',
    dataDir: '',
    raftConfig: null,
    replicas: 1,
    dedicatedWal: false,
    connectionConfig: null,
    sqlMySQL: false,
    sqlPostgreSQL: false,
    etcdEnabled: false,
    etcdListenAddr: defaultEtcdListenAddr,
    etcdAdvertiseUrls: [],
    barrierEnabled: false,
    sealMode: 'none',
    sealConfig: { ...defaultSealConfig },
    barrierPassphrase: '',
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Advances the wizard to the next step based on the current mode's step
 * sequence. No-op when on the final step.
 */
export function nextStep(): void {
    const steps = activeSteps();
    const currentIndex = steps.indexOf(dbWizardStore.currentStep);
    if (currentIndex === -1 || currentIndex >= steps.length - 1) {
        return;
    }
    const next = steps[currentIndex + 1];
    if (next !== undefined) {
        dbWizardStore.currentStep = next;
    }
}

/**
 * Moves the wizard back to the previous step based on the current mode's
 * step sequence. No-op when on the first step.
 */
export function prevStep(): void {
    const steps = activeSteps();
    const currentIndex = steps.indexOf(dbWizardStore.currentStep);
    if (currentIndex <= 0) {
        return;
    }
    const prev = steps[currentIndex - 1];
    if (prev !== undefined) {
        dbWizardStore.currentStep = prev;
    }
}

/**
 * Resets the database wizard to its initial state, clearing all user-provided
 * configuration values.
 */
export function resetDatabaseWizard(): void {
    dbWizardStore.currentStep = 'name';
    dbWizardStore.name = '';
    dbWizardStore.engine = 'kv';
    dbWizardStore.mode = 'embedded';
    dbWizardStore.serverMode = 'standalone';
    dbWizardStore.backend = 'pebble';
    dbWizardStore.dataDir = '';
    dbWizardStore.raftConfig = null;
    dbWizardStore.replicas = 1;
    dbWizardStore.dedicatedWal = false;
    dbWizardStore.connectionConfig = null;
    dbWizardStore.sqlMySQL = false;
    dbWizardStore.sqlPostgreSQL = false;
    dbWizardStore.etcdEnabled = false;
    dbWizardStore.etcdListenAddr = defaultEtcdListenAddr;
    dbWizardStore.etcdAdvertiseUrls = [];
    dbWizardStore.barrierEnabled = false;
    dbWizardStore.sealMode = 'none';
    dbWizardStore.sealConfig = { ...defaultSealConfig };
    dbWizardStore.barrierPassphrase = '';
}

/**
 * Clears the barrier passphrase from the store. The wizard calls it when it is
 * torn down, so leaving it by any route -- not only Cancel or a create --
 * leaves no passphrase behind.
 */
export function clearBarrierPassphrase(): void {
    dbWizardStore.barrierPassphrase = '';
}

/**
 * Returns the barrier passphrase for the create request and clears it from
 * the store, so it lives no longer than the request that carries it.
 */
export function takeBarrierPassphrase(): string {
    const passphrase = dbWizardStore.barrierPassphrase;
    dbWizardStore.barrierPassphrase = '';
    return passphrase;
}
