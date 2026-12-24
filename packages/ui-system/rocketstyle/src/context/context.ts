import type { VNodeChild } from '@pyreon/core'
import { nativeCompat, provide, useContext } from '@pyreon/core'
import { _showsChildren } from '@pyreon/core/internal'
import { computed, runUntracked } from '@pyreon/reactivity'
import { ThemeContext } from '@pyreon/styler'
import { Provider as CoreProvider, context, isEmpty, resolveCssVariables } from '@pyreon/ui-core'
import { getThemeEngine } from '@pyreon/ui-core/internal'
import { MODE_DEFAULT, THEME_MODES_INVERSED } from '../constants'
import { isObj } from '../utils/theme'

// Both `rootSize` and `breakpoints` are OPTIONAL — the rest of the chain
// handles their absence: `enrichTheme` defaults rootSize to 16,
// `makeItResponsive` short-circuits to plain CSS when breakpoints are
// empty, and `value()` defaults rootSize to 16 internally. Marking
// either as required here over-constrained user themes downstream
// (e.g. a minimal `{ colors: { primary: '#228be6' } }` theme passed
// to the public Provider was a TS error even though it works at runtime).
//
// Shape matches `@pyreon/unistyle` `PyreonTheme` and the downstream
// `@pyreon/ui-core` Provider's `Partial<...>`-wrapped theme — `?:` with
// no explicit `| undefined` so the downstream Partial composition holds
// under `exactOptionalPropertyTypes: true`.
type Theme = {
  rootSize?: number
  breakpoints?: Record<string, number>
} & Record<string, unknown>

export type TProvider = {
  children: VNodeChild
  theme?: Theme | undefined
  mode?: 'light' | 'dark' | undefined
  inversed?: boolean | undefined
  provider?: ((props: Record<string, unknown>) => VNodeChild) | undefined
}

/**
 * `own` over `outer`, key by key at every depth. A value of `outer` that starts
 * with `variable` stays: it is a CSS variable, and a `PyreonUI` declares it.
 */
const addTheme = (
  own: Record<string, unknown>,
  outer: Record<string, unknown>,
  variable: string | false,
): Record<string, unknown> => {
  const out = { ...outer }
  for (const key in own) {
    const value = own[key]
    const around = outer[key]
    if (isObj(value) && isObj(around)) out[key] = addTheme(value, around, variable)
    else if (!variable || typeof around !== 'string' || !around.startsWith(variable)) out[key] = value
  }

  return out
}

// Dev only: the warning about `mode` with CSS variables was given.
let _warnedMode = false

/**
 * Top-level theme and mode provider for rocketstyle components.
 * Reads the parent context, merges incoming props, and resolves
 * the active mode (with optional inversion for nested dark/light switching).
 *
 * In Pyreon, context is provided via provide() instead of React.Provider.
 *
 * REACTIVE: every value handed to the provider is a GETTER that re-reads the
 * parent context and this component's props on access. Components run once, so
 * the previous shape — `const ctx = getCtx()` + an object spread at setup —
 * froze the parent's mode at mount: `<Provider inversed>` under a
 * `<PyreonUI mode={mode()}>` kept its first inverted value forever, and a
 * signal-driven `theme`/`mode` prop (a compiler getter) was resolved once. The
 * getters keep each read lazy, so a rocketstyle consumer reading `.mode` inside
 * its resolution computed subscribes to exactly the parent mode it depends on
 * (and reading only `.theme` never subscribes to mode — same contract as
 * `PyreonUI`'s own core-context getters).
 */
const Provider = (props: TProvider): VNodeChild => {
  const getCtx = useContext(context)
  // The provider COMPONENT is structural — which component renders is fixed
  // at mount, exactly like any other component choice.
  const FinalProvider = props.provider ?? CoreProvider

  if (process.env.NODE_ENV !== 'production') {
    if (!_warnedMode && resolveCssVariables().enabled && runUntracked(() => props.mode || props.inversed)) {
      _warnedMode = true
      // oxlint-disable-next-line no-console
      console.warn(
        "[Pyreon] <Provider mode> of rocketstyle does not switch mode() pairs with init({ cssVariables: true }): " +
          'they follow the nearest <PyreonUI>. Write <PyreonUI mode="dark"> or <PyreonUI inversed> instead.',
      )
    }
  }

  // Computed, so a theme literal that reads a signal is one object for every
  // component below, and is resolved once per change.
  const ownTheme = computed(() =>
    isEmpty(props.theme) ? undefined : getThemeEngine().enrichTheme(props.theme!),
  )

  // The theme goes to the styler as well: the CSS reads its breakpoints, media
  // queries and root size there. Inside another provider it adds to the theme
  // around it, so a theme with one key keeps the breakpoints of the app.
  const parentTheme = useContext(ThemeContext)
  const styledTheme = computed(() => {
    const own = ownTheme()
    const outer = parentTheme()
    if (!own) return outer
    if (isEmpty(outer)) return own
    const { enabled, prefix } = resolveCssVariables()

    // Breakpoints are one set: the own ones replace the outer ones as a whole.
    return getThemeEngine().enrichTheme({
      ...addTheme(own, outer, enabled && `var(--${prefix}-`),
      ...(own.breakpoints && { breakpoints: own.breakpoints }),
    })
  })
  provide(ThemeContext, styledTheme)

  const resolveMode = (): 'light' | 'dark' => {
    const mode = props.mode ?? getCtx().mode
    if (!mode) return MODE_DEFAULT
    return props.inversed ? THEME_MODES_INVERSED[mode] : mode
  }

  const result = FinalProvider({
    get mode() {
      return resolveMode()
    },
    get isDark() {
      return resolveMode() === 'dark'
    },
    get isLight() {
      return resolveMode() === 'light'
    },
    get theme() {
      return ownTheme() ?? getCtx().theme
    },
    provider: FinalProvider,
    get children() {
      return props.children
    },
  })

  return result ?? null
}

// Mark as native — reads useContext() and delegates to CoreProvider, both
// of which need Pyreon's setup frame.

export { context }

// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
export default /* @__PURE__ */ _showsChildren(/* @__PURE__ */ nativeCompat(Provider))