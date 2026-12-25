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
  let { text, position = "top" }: { text: string; position?: "top" | "bottom" | "left" | "right" } = $props();
</script>

<span
  class="tooltip tooltip-{position} inline-flex cursor-help"
  data-tip={text}
>
  <span class="inline-flex h-4 w-4 items-center justify-center rounded-full border border-base-content/20 text-[10px] font-medium text-base-content/40 hover:border-base-content/40 hover:text-base-content/60">
    ?
  </span>
</span>
