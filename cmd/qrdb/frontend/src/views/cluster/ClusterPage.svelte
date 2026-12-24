<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  Cluster (#/cluster): the raft members of every shard on this node, the
  joins waiting for an operator, and the node keyspace's compaction policy.
  Each section owns its sheets (?sheet=...); see the section files.
-->
<script lang="ts">
  import type { Client } from "@qrdb/sdk";
  import JoinSection from "./JoinSection.svelte";
  import MembersSection from "./MembersSection.svelte";
  import NodeCompactionSection from "./NodeCompactionSection.svelte";

  let { client }: { client: Client } = $props();
</script>

<div class="flex flex-col gap-8" data-testid="cluster-page">
  <header>
    <h1 class="text-2xl font-semibold">Cluster</h1>
    <p class="text-sm text-lichen">Who is in each shard, who may join, and how the node keyspace is compacted.</p>
  </header>

  <MembersSection {client} />
  <JoinSection {client} />
  <NodeCompactionSection {client} />
</div>
