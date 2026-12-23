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
  type StatusVariant = "success" | "warning" | "error" | "info";

  let {
    label,
    variant = "info",
    pulse = false,
  }: {
    label: string;
    variant?: StatusVariant;
    pulse?: boolean;
  } = $props();

  const variantClasses: Readonly<Record<StatusVariant, string>> = {
    success: "badge-success",
    warning: "badge-warning",
    error: "badge-error",
    info: "badge-info",
  } as const;

  const dotColors: Readonly<Record<StatusVariant, string>> = {
    success: "bg-success",
    warning: "bg-warning",
    error: "bg-error",
    info: "bg-info",
  } as const;
</script>

<span class="badge badge-sm gap-1.5 {variantClasses[variant]}">
  <span
    class="inline-block h-1.5 w-1.5 rounded-full {dotColors[variant]}"
    class:animate-pulse={pulse}
  ></span>
  {label}
</span>
