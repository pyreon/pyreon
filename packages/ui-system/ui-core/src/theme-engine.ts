import type { setStyleExtraction } from '@pyreon/styler/internal'
import isEmpty from './isEmpty'

/**
 * The theme-normalization engine (`enrichTheme` / `themeToCssVars` /
 * `cpseRewrite`) lives in `@pyreon/unistyle` — it's built on unistyle's own
 * responsive machinery. `<PyreonUI>` (here in the base `@pyreon/ui-core`)
 * needs it, but ui-core is the FOUNDATION of the ui-system layer and must NOT
 * depend on unistyle: unistyle depends on ui-core (`config`/`context`/…), so a
 * `ui-core → unistyle` edge is a cycle.
 *
 * The break follows the repo's established anti-cycle convention — a
 * registration seam (cf. `@pyreon/router`'s `_setDefaultChromeLayout`,
 * `@pyreon/styler`'s `setStyleExtraction`, `@pyreon/core`'s
 * `setSnapshotCapture`): `@pyreon/unistyle` REGISTERS its engine here at
 * module load, and `<PyreonUI>` reads it via `getThemeEngine()`. ui-core keeps
 * ZERO dependency on unistyle; the graph is acyclic (unistyle → ui-core only).
 */

/**
 * Theme object with breakpoints, rootSize, and custom keys. The canonical
 * definition lives here (the ui-system base) so `@pyreon/unistyle` and
 * `@pyreon/ui-core` agree on it without a dependency cycle; `@pyreon/unistyle`
 * re-exports it for back-compat.
 */
export type PyreonTheme = {
  rootSize?: number
  breakpoints?: Record<string, number>
  __PYREON__?: {
    sortedBreakpoints: string[] | undefined
    // oxlint-disable-next-line typescript/no-explicit-any
    media: Record<string, (...args: any[]) => any> | undefined
  }
} & Record<string, unknown>

/** The theme engine `@pyreon/unistyle` registers, consumed by `<PyreonUI>`. */
export interface ThemeEngine {
  /** The breakpoints for a theme that has none (`breakpointsOf`). */
  breakpoints: Record<string, number>
  enrichTheme: (theme: PyreonTheme) => PyreonTheme
  themeToCssVars: (
    theme: PyreonTheme,
    opts?: { prefix?: string | undefined },
    // `className`: the class of a nested provider with this theme, kept here
    // because the result is memoized for the theme.
  ) => { vars: Record<string, unknown>; css: string; className?: string }
  // Same shape `@pyreon/styler`'s `setStyleExtraction` expects for its rewrite
  // fn — `<PyreonUI>` passes it straight through, so reuse styler's type and
  // ui-core never needs unistyle's `cpse` types.
  cpseRewrite: Parameters<typeof setStyleExtraction>[1]
  /**
   * Turn a resolved theme object into responsive CSS — unistyle's
   * `makeItResponsive`, with unistyle supplying its own `styles` internally so
   * this seam stays narrow.
   *
   * Exists because `.theme()` on a rocketstyle chain supplies VALUES, and
   * nothing turned them into CSS unless the author also chained `.styles()`.
   * `@pyreon/native-compiler` reads `.theme()` statically and emits real view
   * modifiers, so one declaration was fully styled on iOS/Android and
   * completely unstyled in a browser. rocketstyle cannot import unistyle
   * (it does not depend on it, and must keep working without it), so the
   * bridge arrives the same way `enrichTheme` does.
   */
  responsiveStyles: (theme: unknown, css: unknown) => unknown
}

let _engine: ThemeEngine | null = null
let _warnedFallback = false

// Minimal, no-op engine used when `@pyreon/unistyle` is NOT in the module graph.
// It keeps `<PyreonUI>` FUNCTIONAL (theme passes through un-enriched, no CSS
// variables, no CPSE) instead of throwing — a real app that renders PyreonUI
// through only `@pyreon/rocketstyle` (which doesn't pull unistyle) must not
// crash. When unistyle loads it registers the real engine, which wins.
const FALLBACK_ENGINE: ThemeEngine = {
  breakpoints: {},
  enrichTheme: (theme) => theme,
  themeToCssVars: () => ({ vars: {}, css: '' }),
  cpseRewrite: ((fragment: string) => fragment) as ThemeEngine['cpseRewrite'],
  // No unistyle in the graph means no responsive engine to render through, so
  // emit nothing — the same "degrade, never throw" contract the rest of this
  // fallback keeps. A bare-rocketstyle app is exactly as styled as before.
  responsiveStyles: () => undefined,
}

/**
 * Registers the theme engine. Called by `@pyreon/unistyle` at module load —
 * user code never calls this. Reached through `@pyreon/ui-core/internal`.
 *
 * @internal
 */
export function setThemeEngine(engine: ThemeEngine): void {
  _engine = engine
}

/**
 * The breakpoints that values of a component under `theme` are read with: its
 * own, or the default ones `@pyreon/unistyle` registered. Empty when that isn't
 * loaded: then nothing renders per breakpoint.
 *
 * @internal
 */
export const breakpointsOf = (theme: { breakpoints?: unknown } | undefined): Record<string, number> => {
  const own = theme?.breakpoints as Record<string, number> | undefined

  return own && !isEmpty(own) ? own : (_engine ?? FALLBACK_ENGINE).breakpoints
}

/** Whether `@pyreon/unistyle` is loaded. */
export const hasThemeEngine = (): boolean => _engine !== null

/**
 * Reads the theme engine for `<PyreonUI>`. Returns the engine
 * `@pyreon/unistyle` registered at module load; if unistyle isn't in the graph,
 * returns a minimal FALLBACK (identity enrich, no CSS vars, no CPSE) + warns
 * ONCE in dev — so PyreonUI degrades gracefully rather than crashing. Import
 * `@pyreon/unistyle` for full theming (default breakpoints/spacing, CSS
 * variables, CPSE); every styled `@pyreon` UI package except bare rocketstyle
 * pulls it in transitively. Reached through `@pyreon/ui-core/internal`.
 *
 * @internal
 */
export function getThemeEngine(): ThemeEngine {
  if (_engine === null) {
    if (process.env.NODE_ENV !== 'production' && !_warnedFallback) {
      _warnedFallback = true
      console.warn(
        '[Pyreon] <PyreonUI> is using a minimal fallback theme engine because ' +
          '@pyreon/unistyle is not loaded — theme enrichment (default ' +
          'breakpoints/spacing), CSS variables, and CPSE are disabled. Import ' +
          '"@pyreon/unistyle" for full theming.',
      )
    }

    return FALLBACK_ENGINE
  }

  return _engine
}
