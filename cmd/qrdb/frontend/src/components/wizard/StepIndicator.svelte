<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.
-->

<script lang="ts">
  /** Step labels to display. */
  interface Props {
    steps: readonly string[];
    currentIndex: number;
  }

  let { steps, currentIndex }: Props = $props();
</script>

<ul class="steps w-full mb-6">
  {#each steps as label, i (i)}
    <li class="step" class:step-primary={i <= currentIndex}>
      {label}
    </li>
  {/each}
</ul>
