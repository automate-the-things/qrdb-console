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

// The ui component set (docs/gui/engineering.md, Components). Views build from
// these; nothing here knows about the daemon.

export { default as Button } from "./Button.svelte";
export { default as ConfirmDialog } from "./ConfirmDialog.svelte";
export { default as EmptyState } from "./EmptyState.svelte";
export { default as Field } from "./Field.svelte";
export { default as IconButton } from "./IconButton.svelte";
export { default as Menu } from "./Menu.svelte";
export { default as SegmentedControl } from "./SegmentedControl.svelte";
export { default as Select } from "./Select.svelte";
export { default as Sheet } from "./Sheet.svelte";
export { default as Signet } from "./Signet.svelte";
export { default as Skeleton } from "./Skeleton.svelte";
export { default as StatusDot } from "./StatusDot.svelte";
export { default as Table } from "./Table.svelte";
export { default as Tabs } from "./Tabs.svelte";
export { default as TextInput } from "./TextInput.svelte";
export { default as Toast } from "./Toast.svelte";
export { default as Toggle } from "./Toggle.svelte";
export type {
  Column,
  FieldControl,
  IconComponent,
  MenuItem,
  Option,
  SealMark,
  Tone,
} from "./types.ts";
