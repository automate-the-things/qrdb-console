<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  DatabaseBarrierSettings.svelte
  ==============================
  A database's encryption barrier as the server holds it. The barrier is
  fixed at creation: the backend refuses enabling, disabling, a strategy
  change and a Shamir M-of-N change (BarrierMigrationNotSupportedError); an
  M-of-N change is a quorum rekey, run from the share holders panel.
-->
<script lang="ts">
  import type { DatabaseInfo } from "@qrdb/sdk";
  import SettingsSection from "./SettingsSection.svelte";

  let { database }: { database: DatabaseInfo } = $props();

  let enabled = $derived(database.barrier?.enabled ?? false);
  let mode = $derived(database.barrier?.mode || "passphrase");
</script>

<SettingsSection testid="db-settings-barrier" title="Encryption barrier">
  <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm text-bone">
    <dt class="text-lichen">Enabled</dt>
    <dd data-testid="barrier-enabled">{enabled ? "Yes" : "No"}</dd>
    {#if enabled}
      <dt class="text-lichen">Mode</dt>
      <dd data-testid="barrier-mode">{mode === "shamir" ? "Shamir" : "Passphrase"}</dd>
      {#if mode === "shamir"}
        <dt class="text-lichen">Shares (M-of-N)</dt>
        <dd class="font-mono" data-testid="barrier-shares">
          {database.barrier?.sharesRequired ?? "?"} of {database.barrier?.sharesTotal ?? "?"}
        </dd>
      {/if}
    {/if}
  </dl>
  <p class="text-sm text-lichen" data-testid="barrier-fixed-note">
    The barrier is fixed when the database is created: it cannot be enabled, disabled or
    switched to another mode afterwards. Changing a Shamir barrier's M-of-N is a quorum
    rekey, run from the share holders panel.
  </p>
</SettingsSection>
