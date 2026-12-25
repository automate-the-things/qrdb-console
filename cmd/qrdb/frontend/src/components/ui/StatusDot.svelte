<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  StatusDot: a small coloured dot and its label. The label is always
  rendered (colour is never the only signal); `hideLabel` keeps it for
  assistive tech only.
-->
<script lang="ts">
  import type { Tone } from "./types.ts";

  let {
    tone = "neutral",
    label,
    hideLabel = false,
    pulse = false,
  }: {
    tone?: Tone;
    label: string;
    hideLabel?: boolean;
    /** Live activity (a running job). Still under reduced motion. */
    pulse?: boolean;
  } = $props();

  const tones: Record<Tone, string> = {
    neutral: "bg-lichen",
    ok: "bg-verdigris",
    warn: "bg-brass",
    danger: "bg-wax",
    info: "bg-series-3",
  };
</script>

<span class="inline-flex items-center gap-1.5 text-sm text-bone" data-tone={tone}>
  <span
    class="size-2 shrink-0 rounded-full {tones[tone]} {pulse ? 'motion-safe:animate-pulse' : ''}"
    aria-hidden="true"
  ></span>
  <span class={hideLabel ? "sr-only" : ""}>{label}</span>
</span>
