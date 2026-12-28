// What other modules need of `color-mode.tsx` without importing it: a reader of the
// theme, and the test-reset hook for `initColorMode()`'s refcount, split out of the
// `@pyreon/zero/color-mode` entry so the reset is not public API (it is on
// `@pyreon/zero/internal`). The refcount itself stays in `color-mode.tsx`, which
// registers the closure that resets it when it loads — one slot, replaced
// (never accumulated) on re-evaluation.

import type { ColorModeInput } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

// Reads the theme, on a server the one of the current request, so the function
// is the same for every request. A signal, because `color-mode.tsx` can load after
// something has asked, for example with a lazy `<ColorModeToggle>`.
// pyreon-lint-disable-next-line pyreon/no-module-signal-in-server-package -- set once, when the module loads, and never by a request
const themeReader = signal<(() => ColorModeInput) | undefined>(undefined)

/** Called once by `color-mode.tsx` at module load. */
export function setThemeReader(read: () => ColorModeInput): void {
  themeReader.set(read)
}

/** The theme, for a module that must not ship `color-mode.tsx` to an app without one: there it is `'system'`. */
export function currentTheme(): ColorModeInput {
  return themeReader()?.() ?? 'system'
}

let resetInitTheme: (() => void) | null = null

/** Called once by `color-mode.tsx` at module load. */
export function setInitThemeReset(reset: () => void): void {
  resetInitTheme = reset
}

/**
 * Reset the refcount + shared teardown. Test-only. A no-op when `color-mode.tsx`
 * has not loaded (nothing to reset).
 *
 * @internal
 */
export function _resetInitThemeForTests(): void {
  resetInitTheme?.()
}

/** The `media` of the icon for `mode`: the visitor's choice of theme decides, and without one the system does. */
export function mediaFor(mode: string | undefined): string {
  const chosen = currentTheme()
  if (chosen === 'system') return `(prefers-color-scheme: ${mode})`

  return chosen === mode ? 'all' : 'not all'
}
