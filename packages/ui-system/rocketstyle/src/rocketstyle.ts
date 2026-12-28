import { mergeProps } from '@pyreon/core'
import { _mergePropsOmit, _renderAppComponent } from '@pyreon/core/internal'
import { runUntracked } from '@pyreon/reactivity'
import { SizedMap } from '@pyreon/sized-map'
import {
  compose,
  config,
  hoistNonReactStatics,
  omit,
  pick,
  render,
  resolveCssVariables,
} from '@pyreon/ui-core'
import { getThemeEngine } from '@pyreon/ui-core/internal'
import { LocalThemeManager } from './cache'
import { CONFIG_KEYS, PSEUDO_AND_META_KEYS, PSEUDO_KEYS, STYLING_KEYS } from './constants'
import createLocalProvider from './context/createLocalProvider'
import { useLocalContext } from './context/localContext'
import { rocketstyleAttrsHoc } from './hoc'
import { useTheme } from './hooks'
import type { Configuration, ExtendedConfiguration } from './types/configuration'
import type { RocketComponent } from './types/rocketComponent'
import type { InnerComponentProps, RocketStyleComponent } from './types/rocketstyle'
import type { ComponentFn } from './types/utils'
import { calculateChainOptions, calculateStylingAttrs, pickStyledAttrs } from './utils/attrs'
import { chainOptions, chainOrOptions, chainReservedKeyOptions } from './utils/chaining'
import { calculateHocsFuncs } from './utils/compose'
import { getDimensionsMap } from './utils/dimensions'
import { createStaticsChainingEnhancers, createStaticsEnhancers } from './utils/statics'
import { calculateStyles } from './utils/styles'
import { getDimensionThemes, getParamsTheme, getTheme, getThemeByMode, getThemeFromChain } from './utils/theme'
import { warnUnknownValues, warnWrongShape } from './utils/warnUnknownValues'

// Dev-time counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * Core rocketstyle component factory. Creates a fully-featured Pyreon component
 * that integrates theme management (with light/dark mode support), multi-tier
 * WeakMap caching, dimension-based styling props, pseudo-state detection, and
 * chainable static methods (`.attrs()`, `.theme()`, `.styles()`, `.config()`, etc.).
 *
 * In Pyreon, components are plain functions that run once per mount.
 * No forwardRef, useMemo, useState — ref flows as a normal prop.
 */

// --------------------------------------------------------
// cloneAndEnhance
// --------------------------------------------------------
type CloneAndEnhance = (
  defaultOpts: Configuration,
  opts: Partial<ExtendedConfiguration>,
) => ReturnType<typeof rocketComponent>

/**
 * Clones the current configuration and merges new options, returning a fresh
 * rocketComponent.
 *
 * Component-swap reset: when `opts.component` is set AND differs from the
 * current `defaultOpts.component`, the prior `attrs`, `priorityAttrs`,
 * `filterAttrs`, and `compose` chains are dropped — they were tailored to the
 * previous component's prop shape, and applying them to a different component
 * silently leaks invalid props through to the DOM (e.g. `disabled` on an
 * `<a>`). Callers who want to preserve them must re-chain explicitly:
 *
 *   const NewBtn = Button.config({ component: 'a' }).attrs(sharedAttrs)
 */
const cloneAndEnhance: CloneAndEnhance = (defaultOpts, opts) => {
  const componentChanged = opts.component != null && opts.component !== defaultOpts.component

  return rocketComponent({
    ...defaultOpts,
    attrs: componentChanged
      ? chainOptions(opts.attrs, [])
      : chainOptions(opts.attrs, defaultOpts.attrs),
    filterAttrs: componentChanged
      ? [...(opts.filterAttrs ?? [])]
      : [...(defaultOpts.filterAttrs ?? []), ...(opts.filterAttrs ?? [])],
    priorityAttrs: componentChanged
      ? chainOptions(opts.priorityAttrs, [])
      : chainOptions(opts.priorityAttrs, defaultOpts.priorityAttrs),
    statics: { ...defaultOpts.statics, ...opts.statics },
    // `.params()` merges by key: a later call overrides a param of the same name.
    params: opts.params ? { ...defaultOpts.params, ...opts.params } : defaultOpts.params,
    compose: componentChanged ? { ...opts.compose } : { ...defaultOpts.compose, ...opts.compose },
    ...chainOrOptions(CONFIG_KEYS, opts, defaultOpts),
    ...chainReservedKeyOptions([...defaultOpts.dimensionKeys, ...STYLING_KEYS], opts, defaultOpts),
  } as Parameters<typeof rocketComponent>[0])
}

// --------------------------------------------------------
/**
 * Default `.styles()` for a chain that declared none — renders `$rocketstyle`
 * (the resolved theme for this instance's dimensions) through unistyle's
 * responsive engine.
 *
 * The pseudo-state groups are stripped: they are nested theme objects, not CSS
 * declarations, and emitting them at the top level would produce garbage
 * properties. Handling them properly is what an explicit `.styles()` chain is
 * for — this default covers the base declarations, which is what a `.theme()`
 * with no styles is asking for.
 */
// COVERAGE: the interpolated callback below runs only when the styler RESOLVES
// the rule, i.e. during a real render. Every rendering test in this package is
// a `*.browser.test.tsx` -- the node tests here are structural (chaining,
// attrs, compose) -- so the node coverage run cannot reach it by construction.
// It IS covered, in real Chromium, by `theme-only-chain-styles.browser.test.tsx`,
// which asserts that a `.theme()`-only chain renders its values as CSS and that
// an explicit `.styles()` chain does not double-apply. Deleting that test
// removes this code's only cover.
/* v8 ignore start */
const defaultThemeBridge = (css: any) => css`
  ${(props: Record<string, any>) => {
    const rocketstyle = props.$rocketstyle
    if (!rocketstyle) return ''
    // Discarded on purpose — see the doc comment: these are nested theme
    // OBJECTS, not declarations, so they must not reach the base emit.
    const { hover: _h, focus: _f, active: _a, disabled: _d, ...base } = rocketstyle
    const rendered = getThemeEngine().responsiveStyles(base, css)
    return typeof rendered === 'function' ? rendered(props) : (rendered ?? '')
  }}
`
/* v8 ignore stop */

/** A pseudo-state prop. `readonly` is the HTML spelling of `readOnly`. */
const readPseudoProp = (props: Record<string, unknown>, key: string): unknown => {
  const value = props[key]

  return value === undefined && key === 'readOnly' ? props.readonly : value
}

// rocketComponent
// --------------------------------------------------------
/**
 * The `.params()` props of one render: their values and the memo-key segment.
 * Values join the key by VALUE (JSON: `1` and `'1'` differ, a breakpoint
 * object or array by content), so equal values across instances share the
 * memo entry, the `$rocketstyle` identity and the class. Reading a
 * signal-driven param here tracks it, like a dimension prop.
 */
const readParams = (
  keys: string[],
  props: Record<string, unknown>,
): { key: string; values: Record<string, unknown> } | undefined => {
  if (keys.length === 0) return undefined
  let key = ''
  const values: Record<string, unknown> = {}
  for (const k of keys) {
    let v = props[k]
    if (typeof v === 'function') v = (v as () => unknown)()
    key += '|' + (v == null ? '' : JSON.stringify(v))
    if (v != null) values[k] = v
  }

  return { key, values }
}

/** The memo-key segment of the active dimension values. */
const dimensionKey = (dimensions: Record<string, unknown>, state: Record<string, unknown>): string => {
  let key = ''
  for (const dimName in dimensions) {
    const v = state[dimName]
    // Multi-key dimensions (e.g. variant={['primary', 'rounded']}) are
    // arrays. The key keeps the list order: the slices merge in it, so
    // `['a','b']` and `['b','a']` are two different looks.
    if (Array.isArray(v)) {
      key += '|' + v.join(',')
    } else {
      // String/number/boolean serialize directly. Anything else (including
      // undefined / objects) gets a typeof tag so we don't collide.
      // The `'~' + typeof v` arm is DEFENSIVE: `_calculateStylingAttrs`
      // only ever resolves a non-multi dimension to a string/number (kept
      // verbatim) or undefined (non-primitive props are coerced to
      // undefined) — never a plain object/function/symbol — so that final
      // arm is structurally unreachable. Kept as a collision guard.
      key +=
        '|' +
        (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
          ? String(v)
          : /* v8 ignore next */ v === undefined
            ? ''
            : '~' + typeof v)
    }
  }

  return key
}

// @ts-expect-error
const rocketComponent: RocketComponent = (options) => {
  const { component, styles } = options
  const { styled } = config

  const _calculateStylingAttrs = calculateStylingAttrs({
    multiKeys: options.multiKeys,
    useBooleans: options.useBooleans,
  })

  const componentName = options.name ?? options.component.displayName ?? options.component.name

  // Create styled component with all options.styles if available.
  // Rocketstyle CSS lives in `@layer rocketstyle`, which is declared
  // AFTER `@layer elements` in the cascade ordering (see sheet.ts).
  // This ensures rocketstyle theme styles always override element base
  // styles regardless of source order.
  // `.theme()` supplies VALUES; something has to turn them into CSS. A chain
  // that declares `.theme()` and no `.styles()` used to render COMPLETELY
  // UNSTYLED on the web, while `@pyreon/native-compiler` reads the same
  // `.theme()` statically and emits real view modifiers — so one declaration
  // was fully styled on iOS/Android and bare in a browser.
  //
  // Only when the author chained NO `.styles()`: an explicit chain already owns
  // the bridge (that is exactly what `el` in @pyreon/ui/components does), and
  // adding a second one would emit the theme twice.
  //
  // Reaches unistyle through ui-core's engine seam rather than a dependency,
  // because rocketstyle does not depend on unistyle and must keep working
  // without it — with no unistyle in the graph the fallback emits nothing, so a
  // bare-rocketstyle app is exactly as styled as before.
  const effectiveStyles = styles && styles.length > 0 ? styles : [defaultThemeBridge]
  const STYLED_COMPONENT = component.IS_ROCKETSTYLE
    ? (props: Record<string, unknown>) => _renderAppComponent(component, props)
    : styled(component, { layer: 'rocketstyle' })`
        ${calculateStyles(effectiveStyles)};
      `

  // --------------------------------------------------------
  // COMPONENT - Final component to be rendered
  // --------------------------------------------------------
  const RenderComponent: ComponentFn<any> = options.provider
    ? createLocalProvider(STYLED_COMPONENT)
    : STYLED_COMPONENT

  // --------------------------------------------------------
  // THEME - Cached & Calculated theme(s)
  // --------------------------------------------------------
  const ThemeManager = new LocalThemeManager()

  // ── Per-definition caches (shared across all instances) ──────────────
  // getDimensionsMap + Object.keys(reservedPropNames) are theme-independent
  // (dimension structure comes from .sizes()/.states()/.variants() chain,
  // not from runtime theme values). Cache them so 50 instances of the same
  // component definition skip the rebuild entirely.
  const _dimensionsCache = new WeakMap<
    object,
    { keysMap: Record<string, unknown>; keywords: Record<string, true | undefined> }
  >()
  const _reservedKeysCache = new WeakMap<object, string[]>()

  // Reuse the module-scope pre-merged constant. Cast away `readonly` for
  // the downstream consumers that take a plain `string[]`. Saves the
  // 6-element array allocation that fired once per `rocketstyle()`
  // definition. Ported from vitus-labs `00fdadc2`.
  const ALL_PSEUDO_KEYS = PSEUDO_AND_META_KEYS as unknown as string[]
  // Static portion of omit keys — PSEUDO_KEYS + filterAttrs + 'pseudo' are definition-scoped.
  // RESERVED_STYLING_PROPS_KEYS is dimension-dependent but also cached per definition.
  // 'pseudo' is included here so we can skip the destructuring spread of mergedProps.
  // `.params()` names: read into the theme below, never forwarded (no DOM attribute).
  const PARAM_KEYS = options.params ? Object.keys(options.params) : []
  const STATIC_OMIT_KEYS = ['pseudo', ...PSEUDO_KEYS, ...PARAM_KEYS, ...(options.filterAttrs ?? [])]
  // Pre-built Set for omit() — avoids per-call Set allocation. Built once the
  // dimension-dependent reserved keys are known (first mount), then reused.
  const _omitSetCache = new WeakMap<string[], Set<string>>()

  // ── Dimension-prop memo (per-definition) ─────────────────────────────
  // Keyed on theme identity → Map<keyString, { rocketstyle, rocketstate }>.
  // The accessors below build a key from (mode, dimension prop tuple,
  // pseudo state tuple) and look up here. On hit they return the SAME
  // object identities for both `$rocketstyle` and `$rocketstate`, which
  // lets the styler's existing `classCache` (keyed on those identities)
  // skip the entire CSS resolve pipeline. On miss they compute fresh
  // and store the result.
  //
  // Why this matters: pre-memo, every Button mount fired 22
  // styler.resolve calls even when the styler-sheet cache hit
  // — the cache catches at the LAST step (insert dedup), but the resolve
  // pipeline still runs to compute the hash. Stable accessor identities
  // mean the styler's classCache hits earlier and the resolves don't run.
  //
  // LRU bound prevents unbounded growth from prop-tuple churn (e.g. a
  // table where every cell has a unique state). 128 entries per theme
  // covers the E2 perf-dashboard reference workload AND high-cardinality
  // surfaces (data tables, design systems with many tokens crossed with
  // size/variant axes, dashboards rendering many small interactive
  // components). The previous cap of 32 was sized for the reference
  // workload only and thrashed at higher cardinalities — measured 45%
  // cache-miss rate (888/2000 lookups) on a 60-unique-tuple Button
  // mount loop, 46% wall-clock regression vs the cap-fits-workload
  // case. Raising the cap 32 → 128 zeroes the cold-resolves counter
  // for that 60-tuple workload at zero implementation cost (the
  // rs-precompute spike's bisect on `spike/rocketstyle-precompute`).
  // Memory: ~12KB per definition
  // per theme at 128 entries × ~100 bytes per entry — negligible vs
  // the 46% runtime win.
  type RsMemoEntry = { readonly rocketstyle: object; readonly rocketstate: object }
  const _rsMemo = new WeakMap<object, SizedMap<string, RsMemoEntry>>()
  const RS_MEMO_CAP = 128
  // Dev only: the unknown dimension values already reported (bounded, see warnUnknownValues).
  const _reported = process.env.NODE_ENV !== 'production' ? new Set<string>() : undefined

  // --------------------------------------------------------
  // COMPOSE - high-order components
  // --------------------------------------------------------
  const hocsFuncs = [rocketstyleAttrsHoc(options), ...calculateHocsFuncs(options.compose)]

  // --------------------------------------------------------
  // ENHANCED COMPONENT
  // --------------------------------------------------------
  // In Pyreon, components are plain functions — no forwardRef needed.
  // Ref flows as a normal prop through the chain.
  // The `.set()` calls in this component body are WeakMap CACHE writes
  // (ThemeManager, _dimensionsCache), NOT reactive signal updates.
  // pyreon-lint-disable-next-line pyreon/no-unbatched-updates
  const EnhancedComponent: ComponentFn<InnerComponentProps> = (props) => {
    // --------------------------------------------------
    // hover - focus - pressed state passed via context from parent component
    // --------------------------------------------------
    const readLocalCtx = useLocalContext(options.consumer)
    const localCtx = options.consumer ? runUntracked(readLocalCtx) : readLocalCtx()

    // --------------------------------------------------
    // general theme and theme mode dark / light passed in context
    // --------------------------------------------------
    // IMPORTANT: Do NOT destructure — useTheme returns getter properties.
    // Destructuring calls getters once and captures static values.
    // Keep the object reference so mode/isDark/isLight re-evaluate lazily.
    const themeAttrs = useTheme(options)

    // --------------------------------------------------
    // Dimension KEY structure is theme-independent — dimension names (e.g.
    // `level3`, `primary`) come from the .sizes()/.states()/.variants()
    // callback structure at component-definition time, not from theme values.
    // Compute reservedPropNames + dimensions once using the initial theme;
    // they remain stable across theme swaps.
    //
    // Dimension VALUES (used in $rocketstyleAccessor) DO depend on theme and
    // are resolved inside the accessor on each tracked invocation — allowing
    // whole-theme swaps (user preference themes) to re-resolve CSS without
    // remounting. WeakMap caches in ThemeManager keep the common static-theme
    // case O(1).
    // --------------------------------------------------
    const initialTheme = themeAttrs.theme
    const initialBaseTheme = (() => {
      const helper = ThemeManager.baseTheme
      if (!helper.has(initialTheme)) {
        helper.set(initialTheme, getThemeFromChain(options.theme, initialTheme, options.inversed))
      }
      return helper.get(initialTheme)
    })()
    const initialDimensionThemes = (() => {
      const helper = ThemeManager.dimensionsThemes
      if (!helper.has(initialTheme)) {
        helper.set(initialTheme, getDimensionThemes(initialTheme, options))
      }
      return helper.get(initialTheme)
    })()

    // Cache getDimensionsMap per dimension-themes identity — all instances
    // of the same component definition share the same dimension structure.
    let dimResult = _dimensionsCache.get(initialDimensionThemes as object)
    if (dimResult) {
      if (process.env.NODE_ENV !== 'production')
        _countSink.__pyreon_count__?.('rocketstyle.dimensionsMap.hit')
    } else {
      dimResult = getDimensionsMap({
        themes: initialDimensionThemes,
        useBooleans: options.useBooleans,
      })
      _dimensionsCache.set(initialDimensionThemes as object, dimResult)
    }
    const { keysMap: dimensions, keywords: reservedPropNames } = dimResult

    // Cache Object.keys() result — same dimension structure = same keys
    let RESERVED_STYLING_PROPS_KEYS = _reservedKeysCache.get(reservedPropNames as object)
    if (!RESERVED_STYLING_PROPS_KEYS) {
      RESERVED_STYLING_PROPS_KEYS = Object.keys(reservedPropNames)
      _reservedKeysCache.set(reservedPropNames as object, RESERVED_STYLING_PROPS_KEYS)
    }

    // Silence "unused" warnings for initialBaseTheme / initialDimensionThemes —
    // they're eagerly populated into ThemeManager caches so the first accessor
    // call hits cache, but not referenced directly.
    void initialBaseTheme
    void initialDimensionThemes

    // --------------------------------------------------
    // Shared accessor resolver.
    //
    // Both `$rocketstyleAccessor` and `$rocketstateAccessor` derive from the
    // same input set (theme, mode, dimension props, pseudo state). Folding
    // them into one resolver lets the dimension-prop memo return the SAME
    // object identities for both — which is what the styler's `classCache`
    // (keyed on `(rocketstyle, rocketstate)` identity) needs to skip the
    // resolve pipeline on cache hit.
    //
    // Reactive contract: this runs inside the styler's `computed()` (one per
    // mounted instance). All signal reads — theme, mode, dimension props,
    // pseudo getters from localCtx — are TRACKED, so any change re-runs the
    // computed which re-resolves the entry. Same key → cached entry; new key
    // → fresh computation, stored under LRU cap.
    // --------------------------------------------------
    // The `.set()` calls here are WeakMap/SizedMap CACHE writes (ThemeManager
    // tiers + _rsMemo), NOT reactive signal updates — batch() does not apply.
    // pyreon-lint-disable-next-line pyreon/no-unbatched-updates
    const _resolveRsEntry = (): RsMemoEntry => {
      // Read reactive inputs (tracks theme + mode signals).
      //
      // Under cssVariables, resolution is mode-FREE — themes carry var()
      // references and the dark/light flip happens in the CSS cascade via
      // the mode attribute. Don't even READ the mode signal: reading would
      // subscribe the surrounding computed and re-run every component's
      // resolver on each flip for nothing. The constant also collapses the
      // memo key's mode segment, so both modes share one cache entry (and
      // one identity — letting styler's identity-keyed classCache skip the
      // resolve pipeline on a flip entirely).
      const cssVarsOn = resolveCssVariables().enabled
      const theme = themeAttrs.theme
      const mode = cssVarsOn ? 'light' : themeAttrs.mode
      const propsRec = props as Record<string, unknown>

      // Resolve active dimensions FIRST so the cache key uses the RESOLVED
      // dimension values, not the raw prop names. Under `useBooleans: true`
      // the user writes `<X primary />` / `<X secondary />` — both map to
      // `state="primary"` / `state="secondary"` after _calculateStylingAttrs
      // resolves the boolean shorthand. Keying off `propsRec[dimName]` would
      // read `undefined` for both (the dimension prop itself was never set)
      // and collide every variant onto the first cached entry. Reading
      // `rocketstateRaw[dimName]` gives the resolved string and partitions
      // them correctly.
      // Resolved from props (not localCtx which has pseudo getters).
      const activeValues = (source: Record<string, unknown>) =>
        _calculateStylingAttrs({ props: pickStyledAttrs(source, reservedPropNames), dimensions })
      const rocketstateRaw = activeValues(propsRec)
      // What the consumer takes from the parent, read here so it is tracked.
      // The component's own value (a prop or an `.attrs()` default) wins.
      const fromParent = readLocalCtx()
      const localPseudo = fromParent.pseudo
      if (options.consumer) {
        const parentValues = activeValues(fromParent)
        for (const dimName in dimensions) rocketstateRaw[dimName] ??= parentValues[dimName]
      }

      if (process.env.NODE_ENV !== 'production' && _reported) warnWrongShape(componentName, rocketstateRaw, propsRec, dimensions as Record<string, Record<string, unknown>>, _reported)

      // Build key: mode | dimensionValues | pseudoState. Reading dimension
      // props + pseudo signals here tracks them in the surrounding computed
      // so any change re-runs us with a different key.
      let key = mode + dimensionKey(dimensions, rocketstateRaw)
      for (const k of ALL_PSEUDO_KEYS) {
        const propV = readPseudoProp(propsRec, k)
        const localV = localPseudo?.[k as keyof typeof localPseudo]
        const v = propV !== undefined ? propV : localV
        key += '|' + (v === undefined ? '' : v ? '1' : '0')
      }
      const paramValues = readParams(PARAM_KEYS, propsRec)
      if (paramValues) key += paramValues.key

      // Cache lookup. SizedMap with lru:true does the touch-on-read
      // internally, so the get() hit path no longer needs the explicit
      // delete + re-set.
      let themeMemo = _rsMemo.get(theme as object)
      if (!themeMemo) {
        themeMemo = new SizedMap({ maxEntries: RS_MEMO_CAP, lru: true })
        _rsMemo.set(theme as object, themeMemo)
      }

      const cached = themeMemo.get(key)
      if (cached) {
        if (process.env.NODE_ENV !== 'production')
          _countSink.__pyreon_count__?.('rocketstyle.dimensionMemo.hit')
        return cached
      }

      // Miss: compute fresh. Counter measures actual theme resolutions
      // (not accessor invocations) — see COUNTERS.md.
      if (process.env.NODE_ENV !== 'production')
        _countSink.__pyreon_count__?.('rocketstyle.getTheme')

      // Resolve base + dimension themes for the CURRENT theme. WeakMap
      // keyed on theme identity — stable-theme renders hit cache in O(1),
      // theme swaps fall through to recompute (once per new theme).
      const baseThemeHelper = ThemeManager.baseTheme
      if (baseThemeHelper.has(theme)) {
        if (process.env.NODE_ENV !== 'production')
          _countSink.__pyreon_count__?.('rocketstyle.localThemeManager.hit')
      } else {
        baseThemeHelper.set(theme, getThemeFromChain(options.theme, theme, options.inversed))
      }
      const baseTheme = baseThemeHelper.get(theme)

      const dimHelper = ThemeManager.dimensionsThemes
      if (dimHelper.has(theme)) {
        if (process.env.NODE_ENV !== 'production')
          _countSink.__pyreon_count__?.('rocketstyle.localThemeManager.hit')
      } else {
        dimHelper.set(theme, getDimensionThemes(theme, options))
      }
      const themes = dimHelper.get(theme)
      if (process.env.NODE_ENV !== 'production' && _reported) {
        warnUnknownValues(componentName, rocketstateRaw, themes, () => getDimensionThemes(theme, options, true), _reported)
      }

      // Resolve mode-specific theme. Under cssVariables the chains contain
      // NO branded mode callbacks (the var-pair factory already returned
      // plain `var()` strings), so the per-mode walk would be a pure deep
      // copy — skip it and use the resolved themes directly.
      let currentModeBaseTheme: ReturnType<typeof getThemeByMode>
      let currentModeThemes: ReturnType<typeof getThemeByMode>
      if (cssVarsOn) {
        currentModeBaseTheme = baseTheme
        currentModeThemes = themes
      } else {
        const modeBaseHelper = ThemeManager.modeBaseTheme[mode]
        if (modeBaseHelper.has(baseTheme)) {
          if (process.env.NODE_ENV !== 'production')
            _countSink.__pyreon_count__?.('rocketstyle.localThemeManager.hit')
        } else {
          modeBaseHelper.set(baseTheme, getThemeByMode(baseTheme, mode))
        }
        currentModeBaseTheme = modeBaseHelper.get(baseTheme)

        const modeDimHelper = ThemeManager.modeDimensionTheme[mode]
        if (modeDimHelper.has(themes)) {
          if (process.env.NODE_ENV !== 'production')
            _countSink.__pyreon_count__?.('rocketstyle.localThemeManager.hit')
        } else {
          modeDimHelper.set(themes, getThemeByMode(themes, mode))
        }
        currentModeThemes = modeDimHelper.get(themes)
      }

      const rocketstyle = getTheme({
        rocketstate: rocketstateRaw,
        themes: currentModeThemes,
        baseTheme: currentModeBaseTheme,
        transformKeys: options.transformKeys,
        appTheme: theme,
        params: paramValues && getParamsTheme(options.params!, paramValues.values, theme, mode, options.inversed),
        multiKeys: options.multiKeys,
        mode,
        inversed: options.inversed,
      })

      // $rocketstate carries dimension state + pseudo flags so the styler
      // emits matching pseudo selectors (`:hover`, `:focus`, etc.).
      const pseudo: Record<string, unknown> = { ...localPseudo }
      for (const k of ALL_PSEUDO_KEYS) {
        const value = readPseudoProp(propsRec, k)
        if (value !== undefined) pseudo[k] = value
      }
      const rocketstate = { ...rocketstateRaw, pseudo }

      // SizedMap.set handles cap-enforced LRU eviction internally.
      const entry: RsMemoEntry = { rocketstyle, rocketstate }
      themeMemo.set(key, entry)
      return entry
    }

    const $rocketstyleAccessor = () => _resolveRsEntry().rocketstyle
    const $rocketstateAccessor = () => _resolveRsEntry().rocketstate

    // --------------------------------------------------
    // final props passed to WrappedComponent
    // --------------------------------------------------
    // Cache a pre-built Set for omit() — avoids building a new Set from
    // the key array on every mount. Same dimension structure = same Set.
    let omitSet = _omitSetCache.get(RESERVED_STYLING_PROPS_KEYS)
    if (omitSet) {
      if (process.env.NODE_ENV !== 'production')
        _countSink.__pyreon_count__?.('rocketstyle.omitSet.hit')
    } else {
      omitSet = new Set([...RESERVED_STYLING_PROPS_KEYS, ...STATIC_OMIT_KEYS])
      _omitSetCache.set(RESERVED_STYLING_PROPS_KEYS, omitSet)
    }

    // Merge localCtx + props via canonical `mergeProps` from @pyreon/core
    // so reactive getter props on `props` (compiler-emitted `_rp(() =>
    // signal())` wrappers converted to getters by `makeReactiveProps`)
    // survive the merge. A plain `{ ...localCtx, ...props }` spread would
    // fire every getter and collapse to static values, defeating
    // reactivity for any downstream JSX accessor reading `props.x`.
    // `useLocalContext` always returns a truthy object (EMPTY_CTX `{ pseudo:
    // {} }` when there's no consumer, otherwise a `{ pseudo, ...result }`
    // object), so the `: props` arm is defensive and never taken.
    //
    // Without `passProps` (the normal case) the merged object exists only to
    // be copied again minus the reserved keys, so merge and omit in ONE pass
    // (`_mergePropsOmit` ≡ `omit(mergeProps(...), omitSet)`; `omitSet` always
    // holds the static reserved keys, so it is never empty). `passProps`
    // needs the merged object itself, so it keeps the two-step form.
    const mergedProps =
      options.passProps && localCtx
        ? mergeProps(localCtx as Record<string, unknown>, props as Record<string, unknown>)
        : /* v8 ignore next */ props

    // omit() preserves descriptors (since ui-core's omit was updated to
    // copy descriptors), so reactive getters carry through to finalProps.
    const finalProps = (
      options.passProps
        ? omit(mergedProps as Record<string, unknown>, omitSet)
        : localCtx
          ? _mergePropsOmit(
              omitSet,
              localCtx as Record<string, unknown>,
              props as Record<string, unknown>,
            )
          : /* v8 ignore next */ omit(props as Record<string, unknown>, omitSet)
    ) as Record<string, any>

    if (options.passProps) {
      const passed = pick(mergedProps, options.passProps)
      // Copy descriptors so any reactive getters in passProps survive.
      // Plain `finalProps[k] = passed[k]` would fire getters at setup time
      // AND silently fail when finalProps[k] is already a getter-only
      // descriptor (assignment to a getter-only property is a no-op in
      // non-strict mode, throws in strict mode).
      const passedDescriptors = Object.getOwnPropertyDescriptors(passed)
      for (const k of Object.keys(passedDescriptors)) {
        Object.defineProperty(finalProps, k, passedDescriptors[k]!)
      }
    }

    // Use defineProperty for these last writes too — if props.ref or
    // an existing finalProps slot happened to carry a getter-only
    // descriptor, plain assignment would silently fail. defineProperty
    // explicitly replaces the descriptor regardless of shape.
    const refDescriptor = Object.getOwnPropertyDescriptor(props, 'ref')
    if (refDescriptor) {
      Object.defineProperty(finalProps, 'ref', refDescriptor)
    }
    // Function accessors — DynamicStyled wraps them in a computed() so
    // mode/dimension changes produce a new CSS class reactively. The
    // computed tracks only these two accessors; the resolve itself runs
    // untracked to prevent exponential cascade from theme deep-reads.
    Object.defineProperty(finalProps, '$rocketstyle', {
      value: $rocketstyleAccessor,
      writable: true,
      enumerable: true,
      configurable: true,
    })
    Object.defineProperty(finalProps, '$rocketstate', {
      value: $rocketstateAccessor,
      writable: true,
      enumerable: true,
      configurable: true,
    })

    // development debugging — tree-shaken in production via import.meta.env.DEV
    if (process.env.NODE_ENV !== 'production') {
      // defineProperty rather than `=` to be safe against any preserved
      // descriptor in this slot (defense-in-depth — `data-rocketstyle`
      // is unlikely to be passed as a user prop, but the writes above
      // use defineProperty for the same reason).
      Object.defineProperty(finalProps, 'data-rocketstyle', {
        value: componentName,
        writable: true,
        enumerable: true,
        configurable: true,
      })

      if (options.DEBUG) {
        const debugPayload = {
          component: componentName,
          rocketstate: $rocketstateAccessor(),
          rocketstyle: $rocketstyleAccessor(),
          dimensions,
          mode: themeAttrs.mode,
          reservedPropNames: RESERVED_STYLING_PROPS_KEYS,
          filteredAttrs: options.filterAttrs,
        }

        // oxlint-disable-next-line no-console
        console.debug(`[rocketstyle] ${componentName} render:`, debugPayload)
      }
    }

    // STATIC VNode — created once, never remounted on mode change.
    // The styled component handles reactive class swaps internally.
    return RenderComponent(finalProps)
  }

  // ------------------------------------------------------
  // Compose HOC chain and create final component
  // ------------------------------------------------------
  const FinalComponent: RocketStyleComponent = compose(...hocsFuncs)(EnhancedComponent)
  FinalComponent.IS_ROCKETSTYLE = true
  FinalComponent.displayName = componentName

  hoistNonReactStatics(FinalComponent as Record<string, unknown>, options.component)

  // ------------------------------------------------------
  // enhance for chaining methods
  // ------------------------------------------------------
  createStaticsChainingEnhancers({
    context: FinalComponent,
    dimensionKeys: options.dimensionKeys,
    func: cloneAndEnhance,
    options,
  })

  FinalComponent.IS_ROCKETSTYLE = true
  FinalComponent.displayName = componentName
  FinalComponent.meta = {}

  // ------------------------------------------------------
  // enhance for statics
  // ------------------------------------------------------
  createStaticsEnhancers({
    context: FinalComponent.meta,
    options: options.statics,
  })

  // Also assign statics directly onto the component so they are
  // discoverable via `"key" in Component` checks (e.g. _documentType).
  createStaticsEnhancers({
    context: FinalComponent,
    options: options.statics,
  })

  // ─── Hoisted attrs chain (T3.1) ──────────────────────────────────────
  //
  // Expose the accumulated `.attrs()` callback chain on the component so
  // external inspectors (notably `extractDocumentTree` from
  // `@pyreon/connector-document`) can compute the post-attrs props
  // without invoking the full component. The previous Path B workaround
  // had to run the entire styled wrapper — JSX tree creation, dimension
  // resolution, the lot — just to read `_documentProps` off the result.
  //
  // Typed surface: `RocketStyleComponent.__rs_attrs` is a `readonly
  // ReadonlyArray<(props) => Record<string, unknown>>`. Empty when
  // no `.attrs()` was ever called. `chain.reduce(Object.assign, {})`
  // produces the post-attrs result for a given props bag.
  //
  // The `readonly` modifier guards external CONSUMERS — internal
  // assignment from the factory itself is the only legitimate write,
  // hence the cast. Do not drop the readonly on the type.
  ;(FinalComponent as unknown as { __rs_attrs: typeof options.attrs }).__rs_attrs =
    options.attrs ?? []
  // The BASE the chain renders: a tag string for `.config({ component: 'hr' })`,
  // otherwise the wrapped component. Read by `@pyreon/atlas` discovery — an
  // `<hr>`-based Divider takes no children, and only this says so, since its
  // attrs chain never sets `tag`.
  ;(FinalComponent as unknown as { __rs_component: unknown }).__rs_component = options.component

  Object.assign(FinalComponent, {
    attrs: (attrs: any, { priority, filter }: any = {}) => {
      const result: Record<string, any> = {}

      if (filter) {
        result.filterAttrs = filter
      }

      if (priority) {
        result.priorityAttrs = attrs as ExtendedConfiguration['priorityAttrs']

        return cloneAndEnhance(options, result)
      }

      result.attrs = attrs as ExtendedConfiguration['attrs']

      return cloneAndEnhance(options, result)
    },

    config: (opts: any = {}) => {
      const result = pick(opts, CONFIG_KEYS) as ExtendedConfiguration

      return cloneAndEnhance(options, result)
    },

    statics: (opts: any) => cloneAndEnhance(options, { statics: opts }),

    params: (map: NonNullable<Configuration['params']>) => {
      if (process.env.NODE_ENV !== 'production') {
        const taken = new Set<string>([
          ...(options.dimensionValues as string[]),
          ...PSEUDO_AND_META_KEYS,
          'pseudo',
        ])
        const clashing = Object.keys(map).filter((k) => taken.has(k))
        if (clashing.length > 0) {
          throw new Error(
            `[Pyreon] rocketstyle "${componentName}": .params() name(s) ${clashing.map((k) => `\`${k}\``).join(', ')} ` +
              'collide with a dimension or pseudo-state prop of this component. Rename the param.',
          )
        }
      }

      return cloneAndEnhance(options, { params: map })
    },

    getStaticDimensions: (theme: any) => {
      const themes = getDimensionThemes(theme, options)

      const { keysMap, keywords } = getDimensionsMap({
        themes,
        useBooleans: options.useBooleans,
      })

      return {
        dimensions: keysMap,
        keywords,
        useBooleans: options.useBooleans,
        multiKeys: options.multiKeys,
      }
    },

    getDefaultAttrs: (props: any, theme: any, mode: any) =>
      calculateChainOptions(options.attrs)([
        props,
        theme,
        {
          render,
          mode,
          isDark: mode === 'dark',
          isLight: mode === 'light',
        },
      ]),
  })

  return FinalComponent
}

export default rocketComponent
