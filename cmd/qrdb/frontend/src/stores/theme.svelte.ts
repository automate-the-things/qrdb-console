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
 * Theme state store.
 *
 * Manages the active DaisyUI theme with localStorage persistence. The
 * theme value is applied to `document.documentElement.dataset.theme` so
 * that DaisyUI's CSS variables resolve correctly.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Supported theme values. */
export type Theme = 'light' | 'dark';

/** Shape of the reactive theme state. */
export interface ThemeState {
    /** Currently active DaisyUI theme. */
    theme: Theme;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** localStorage key used to persist the theme preference. */
const STORAGE_KEY = 'qrdb-theme';

/** Default theme when no persisted preference exists. */
const DEFAULT_THEME: Theme = 'dark';

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/** Reactive theme state. */
export const themeStore: ThemeState = $state({
    theme: DEFAULT_THEME,
});

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Validates that a string is a supported theme value.
 */
function isValidTheme(value: string): value is Theme {
    return value === 'light' || value === 'dark';
}

/**
 * Applies the given theme to the document root element's `data-theme`
 * attribute. Safe to call during SSR (no-ops when `document` is unavailable).
 */
function applyTheme(theme: Theme): void {
    if (typeof document !== 'undefined') {
        document.documentElement.dataset['theme'] = theme;
    }
}

/**
 * Persists the given theme to localStorage. Safe to call during SSR
 * (no-ops when `localStorage` is unavailable).
 */
function persistTheme(theme: Theme): void {
    if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, theme);
    }
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Toggles between the light and dark themes, persists the choice to
 * localStorage, and applies the change to the document root.
 */
export function toggleTheme(): void {
    const next: Theme = themeStore.theme === 'dark' ? 'light' : 'dark';
    themeStore.theme = next;
    persistTheme(next);
    applyTheme(next);
}

/**
 * Reads the persisted theme from localStorage (falling back to the default)
 * and applies it to the document. This should be called once during
 * application initialization.
 */
export function initTheme(): void {
    let theme: Theme = DEFAULT_THEME;

    if (typeof localStorage !== 'undefined') {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored !== null && isValidTheme(stored)) {
            theme = stored;
        }
    }

    themeStore.theme = theme;
    applyTheme(theme);
}
