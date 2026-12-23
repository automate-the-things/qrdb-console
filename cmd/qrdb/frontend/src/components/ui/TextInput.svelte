<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  TextInput: a single-line input. `mono` sets the data face, for values that
  are code or identifiers (keys, hashes, revisions). Use inside a Field for
  its label.
-->
<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  let {
    value = $bindable(""),
    type = "text",
    mono = false,
    size = "md",
    class: extra = "",
    ...rest
  }: Omit<HTMLInputAttributes, "value" | "size"> & {
    value?: string;
    type?: "text" | "search" | "email" | "password" | "url" | "number" | "tel" | "datetime-local";
    mono?: boolean;
    size?: "sm" | "md";
  } = $props();

  const sizes = { sm: "h-7 px-2 text-xs", md: "h-8 px-3 text-sm" };
</script>

<input
  {...rest}
  {type}
  bind:value
  class="w-full min-w-0 rounded-sm border border-outline bg-basalt text-bone transition-colors duration-(--motion-state) placeholder:text-lichen hover:border-lichen focus-visible:border-verdigris disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-wax {mono
    ? 'font-mono'
    : ''} {sizes[size]} {extra}"
/>
