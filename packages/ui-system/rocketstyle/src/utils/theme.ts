import { type CSSResult, type Interpolation, sheet } from '@pyreon/styler'
import { config, isEmpty, merge, resolveCssVariables } from '@pyreon/ui-core'
import { breakpointsOf } from '@pyreon/ui-core/internal'
import type { ThemeModeCallback } from '../types/theme'
import { removeNullableValues } from './collection'
import { isMultiKey } from './dimensions'

// --------------------------------------------------------
// Theme Mode Callback
// --------------------------------------------------------
const MODE_CALLBACK_BRAND = Symbol.for('pyreon.themeModeCallback')

// Dev only: which of the two warnings were given.
const _warnedModes = { pair: false, maps: false }

const warnMode = (problem: 'pair' | 'maps'): void => {
  if (process.env.NODE_ENV !== 'production' && !_warnedModes[problem]) {
    _warnedModes[problem] = true
    console.warn(
      problem === 'pair'
        ? '[Pyreon] mode(light, dark) is inside a string or a function, where its value is not known yet. ' +
            "Put the whole value in it: `border: mode('1px solid black', '1px solid white')`."
        : '[Pyreon] mode(light, dark) has a map, a list or a template on a side, and a CSS variable can only hold one value. ' +
            "Call mode() for each value inside: `color: { xs: mode('black', 'white'), md: mode('red', 'blue') }`.",
    )
  }
}

/** Creates a mode-switching function that returns the light or dark value based on the active mode. */
export const themeModeCallback: ThemeModeCallback = (light, dark) => {
  const fn = (mode: unknown) => {
    if (process.env.NODE_ENV !== 'production' && typeof mode === 'object') warnMode('pair')
    if (!mode || mode === 'light') return light
    return dark
  }
  ;(fn as unknown as Record<string, unknown>).__brand = MODE_CALLBACK_BRAND
  if (process.env.NODE_ENV !== 'production') {
    // A template string writes the source of the function into the CSS.
    fn.toString = () => {
      warnMode('pair')

      return Function.prototype.toString.call(fn)
    }
  }

  return fn
}

// --------------------------------------------------------
// Theme Mode Callback Check
// --------------------------------------------------------
/** Detects whether a value is a `themeModeCallback` function via Symbol brand. */
type IsModeCallback = (value: unknown) => boolean

const isModeCallback: IsModeCallback = (value: unknown) =>
  typeof value === 'function' &&
  (value as unknown as Record<string, unknown>).__brand === MODE_CALLBACK_BRAND

// --------------------------------------------------------
// CSS-variables mode — var-pair factory
// --------------------------------------------------------
// FNV-1a (32-bit, base36) over the pair — STABLE var names for the same
// (light, dark) values across SSR and client, so hydration sees identical
// CSS, and across call sites, so identical pairs dedupe to one variable.
const fnv1a = (s: string): string => {
  let h = 0x811c9dc5

  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }

  return h.toString(36)
}

/**
 * The `mode(light, dark)` factory used when `init({ cssVariables: true })`
 * is on. Instead of a branded callback resolved per mode at theme-resolution
 * time, it allocates ONE hashed custom property carrying both values
 * (`:root`/light + `[data-theme="dark"]` rules, injected idempotently) and
 * returns the `var(--px-m-<hash>)` reference. Component themes become
 * mode-FREE — the dark/light flip happens in the CSS cascade via the mode
 * attribute, never in JS.
 *
 * Returns a STRING where the classic factory returns a branded function —
 * `getThemeByMode` passes strings through untouched, so the resolved theme
 * needs no mode walk at all. Typed via the same `ThemeModeCallback` surface
 * so `.theme()` callbacks are agnostic to which factory they received.
 */
const varThemeModeCallback = ((light: unknown, dark: unknown) => {
  const { prefix, attribute } = resolveCssVariables()

  if (process.env.NODE_ENV !== 'production') {
    if ([light, dark].some((side) => side && typeof side === 'object')) {
      warnMode('maps')
    }
    if (typeof light === 'number' || typeof dark === 'number') {
      // oxlint-disable-next-line no-console
      console.warn(
        '[Pyreon] mode(light, dark) under cssVariables received a NUMBER. The pair is emitted ' +
          'verbatim into CSS, so unit conversion cannot apply — pass unit-complete values ' +
          "(mode('8px', '12px') / mode('0.5rem', '0.75rem')) or unitless-valid ones (line-height).",
      )
    }
  }

  const l = String(light)
  const d = String(dark)
  const varName = `--${prefix}-m-${fnv1a(`${l}\u0000${d}`)}`
  modePairRegistry.set(varName, { light: l, dark: d })
  sheet.injectRules(
    [
      `:root, [${attribute}="light"] { ${varName}: ${l}; }`,
      `[${attribute}="dark"] { ${varName}: ${d}; }`,
    ],
    varName,
    // Ambient: a mode pair is allocated while a theme resolves, and that
    // resolution is memoized — later requests reuse the `var()` reference
    // without re-injecting, so the declaration must reach every request.
    true,
  )

  return `var(${varName})`
}) as unknown as ThemeModeCallback

const inversedVarModeCallback = ((light: unknown, dark: unknown) =>
  varThemeModeCallback(dark, light)) as ThemeModeCallback

/**
 * The `mode` every theme callback receives (`.theme()`, dimensions, params,
 * transforms): classic branded callbacks, or — under cssVariables — the
 * var-pair factory that makes resolved themes mode-free. An `inversed`
 * definition flips the mode it resolves for in the classic form; a mode-free
 * theme has none to flip, so its pairs swap sides instead.
 */
const modeFactory = (inversed?: boolean): ThemeModeCallback =>
  !resolveCssVariables().enabled
    ? themeModeCallback
    : inversed
      ? inversedVarModeCallback
      : varThemeModeCallback

// --------------------------------------------------------
// CSS-variables mode — mode-pair registry (for non-CSS consumers)
// --------------------------------------------------------
// `varName -> { light, dark }` for every `mode(a, b)` pair the var factory
// allocates. Consumers that cannot evaluate CSS custom properties (PDF /
// DOCX / email export via `@pyreon/connector-document`) resolve a
// `var(--<prefix>-m-<hash>)` reference to its raw value for a given mode.
const modePairRegistry = new Map<string, { light: string; dark: string }>()

const VAR_REF_RE = /var\((--[a-zA-Z0-9-]+)\)/g

/**
 * Resolve any `var(--<prefix>-m-<hash>)` mode-pair references in a value to
 * their raw light/dark value, for non-CSS render targets. Unknown var names
 * (theme-leaf vars — those live in `themeToCssVars`'s registry — or anything
 * not allocated by the mode factory) are left untouched; pair this with
 * `resolveCssVarReferences` from `@pyreon/unistyle` to resolve those too.
 * Non-strings and strings without a var ref pass through unchanged.
 *
 * @example
 * // after `<X color={mode('#000', '#fff')} />` under cssVariables:
 * resolveModeVar('var(--px-m-abc123)', 'dark') // '#fff'
 */
export function resolveModeVar(value: unknown, mode: 'light' | 'dark' = 'light'): unknown {
  if (typeof value !== 'string' || value.indexOf('var(') === -1) return value
  return value.replace(VAR_REF_RE, (whole: string, name: string) => {
    const pair = modePairRegistry.get(name)
    return pair ? pair[mode] : whole
  })
}

/** Test-only: clear the mode-pair registry for cross-test isolation. */
export function __resetModePairRegistryForTesting(): void {
  modePairRegistry.clear()
}

// --------------------------------------------------------
// Responsive-aware merge of theme layers
// --------------------------------------------------------
// A theme value is a single value, a mobile-first array or a breakpoint map
// (`{ xs: …, md: … }`). Layers (chained `.theme()`s, then the active dimension
// slices) are deep-merged, and a plain deep merge reads a responsive value
// wrongly: a slice `{ md: X }` over a theme scalar REPLACED it (the value
// below `md` was lost), and over a theme `{ xs: a, lg: b }` it kept `lg: b`
// (the theme won at `lg` over a slice that says "from md up"). The rule here:
// a later responsive value wins from its FIRST defined breakpoint up, and the
// earlier value applies below it. A single value still replaces everything.

// A plain object, or a module namespace (`import * as colors`), which has no constructor.
export const isObj = (v: unknown): v is Record<string, any> =>
  v !== null && typeof v === 'object' && (v.constructor ?? Object) === Object

// A breakpoint map: a plain object whose keys are all breakpoint names and
// whose values are leaves. The leaf check keeps a dimension map whose VALUE
// NAMES are breakpoint names (`.sizes({ sm: {…}, md: {…} })`) a plain object.
const isResponsive = (v: unknown, order: string[]): boolean =>
  Array.isArray(v) ||
  (isObj(v) &&
    Object.keys(v).length > 0 &&
    Object.keys(v).every((k) => order.includes(k) && (v[k] === null || typeof v[k] !== 'object')))

// The value a responsive (or single) value sets AT breakpoint index `i`; a
// single value sits on the smallest breakpoint.
const valueAt = (v: unknown, order: string[], i: number): unknown =>
  Array.isArray(v) ? v[i] : isObj(v) ? v[order[i]!] : i === 0 ? v : undefined

const overlayResponsive = (base: unknown, top: unknown, order: string[]): unknown => {
  const start = order.findIndex((_, i) => valueAt(top, order, i) != null)
  if (start === -1) return base
  const out: Record<string, unknown> = {}
  order.forEach((bp, i) => {
    const value = valueAt(i < start ? base : top, order, i)
    if (value != null) out[bp] = value
  })

  return out
}

// `merge(target, source)` from ui-core (in place, plain objects deep-merged),
// with the responsive rule above. A theme without breakpoints is read with the
// default ones, as unistyle renders it. Without unistyle there are none, and it
// is exactly `merge`.
const breakpointOrder = (theme: Record<string, any> | undefined): string[] => {
  const bps = breakpointsOf(theme)

  return Object.keys(bps).sort((a, b) => bps[a]! - bps[b]!)
}

export const mergeTheme = (
  target: Record<string, any>,
  source: Record<string, any> | null | undefined,
  theme: Record<string, any> | undefined,
): Record<string, any> => {
  const order = breakpointOrder(theme)
  if (order.length === 0 || source == null) return merge(target, source as Record<string, any>)
  const run = (tgt: Record<string, any>, src: Record<string, any>): Record<string, any> => {
    for (const key of Object.keys(src)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
      const t = tgt[key]
      const v = src[key]

      if (t != null && isResponsive(v, order) && (typeof t !== 'object' || isResponsive(t, order))) {
        tgt[key] = overlayResponsive(t, v, order)
      } else tgt[key] = isObj(t) && isObj(v) ? run({ ...t }, v) : v
    }

    return tgt
  }

  return run(target, source)
}

// --------------------------------------------------------
// Params: caller-chosen values mapped to a theme slice
// --------------------------------------------------------
// `.params({ columns: (n) => ({ … }) })`. The mapper sees ONE value; a
// responsive prop (mobile-first array or breakpoint object) is mapped per
// breakpoint and each slice's leaves are placed at that breakpoint, then the
// slices overlay in breakpoint order (`mergeTheme`). Pseudo groups (plain
// objects) are walked, so `hover: { color }` lands as `hover: { color: { md } }`.
type ParamMapper = (value: any, theme: any, mode: ThemeModeCallback) => Record<string, any>

const atBreakpoint = (slice: Record<string, any>, bp: string): Record<string, any> => {
  const out: Record<string, any> = {}
  for (const k in slice) out[k] = isObj(slice[k]) ? atBreakpoint(slice[k], bp) : { [bp]: slice[k] }
  return out
}

export const getParamsTheme = (
  mappers: Record<string, ParamMapper>,
  values: Record<string, unknown>,
  appTheme: Record<string, any>,
  mode: 'light' | 'dark',
  inversed?: boolean,
): Record<string, any> => {
  const factory = modeFactory(inversed)
  const order = breakpointOrder(appTheme)
  const keys = Object.keys(values)
  const map = (key: string, v: unknown) => mappers[key]!(v, appTheme, factory)
  const out: Record<string, any> = {}
  // The default breakpoints are not of the app's making: an object without one of
  // their names is one value, as `makeItResponsive` reads it.
  const isDefault = isEmpty(appTheme.breakpoints)
  const isSingle = (v: unknown): boolean =>
    isObj(v) ? isDefault && !order.some((bp) => bp in v) : !Array.isArray(v)
  const at = (v: unknown, i: number): unknown => {
    if (!isSingle(v)) return valueAt(v, order, i)

    return i === 0 ? v : undefined
  }

  if (order.length === 0 || keys.every((k) => isSingle(values[k]))) {
    for (const k of keys) mergeTheme(out, map(k, values[k]), appTheme)
  } else {
    // Breakpoint by breakpoint, params in declaration order: within one
    // breakpoint a later param wins, as later declarations in one media rule.
    order.forEach((bp, i) => {
      for (const k of keys) {
        const v = at(values[k], i)
        if (v != null) mergeTheme(out, atBreakpoint(map(k, v), bp), appTheme)
      }
    })
  }

  return resolveCssVariables().enabled ? out : getThemeByMode(out, mode)
}

// --------------------------------------------------------
// Get Theme From Chain
// --------------------------------------------------------
/** Reduces an array of chained `.theme()` callbacks into a single merged theme object. */
type OptionFunc = (...arg: any) => Record<string, unknown>

type GetThemeFromChain = (
  options: OptionFunc[] | undefined | null,
  theme: Record<string, any>,
  inversed?: boolean,
) => ReturnType<OptionFunc>

export const getThemeFromChain: GetThemeFromChain = (options, theme, inversed) => {
  const result = {}
  if (!options || isEmpty(options)) return result

  const factory = modeFactory(inversed)

  return options.reduce(
    (acc, item) => mergeTheme(acc, item(theme, factory, config.css), theme),
    result,
  )
}

// --------------------------------------------------------
// calculate dimension themes
// --------------------------------------------------------
/**
 * Computes the theme object for each dimension by evaluating its
 * chained callbacks against the global theme, then strips nullable values
 * (`withEmpty` keeps them: names that are defined without styles).
 */
type GetDimensionThemes = (
  theme: Record<string, any>,
  options: Record<string, any>,
  withEmpty?: boolean,
) => Record<string, any>

export const getDimensionThemes: GetDimensionThemes = (theme, options, withEmpty) => {
  const dims = options.dimensions
  if (isEmpty(dims)) return {}

  const result: Record<string, any> = {}

  for (const key in dims) {
    const [, dimension] = isMultiKey(dims[key] as string | Record<string, unknown>)
    const helper = options[key]

    if (Array.isArray(helper) && helper.length > 0) {
      const values = getThemeFromChain(helper, theme, options.inversed)
      result[dimension] = withEmpty ? values : removeNullableValues(values)
    }
  }

  return result
}

// --------------------------------------------------------
// combine values
// --------------------------------------------------------
/** Reduces an array of option callbacks by calling each with the given args and deep-merging results. */
type CalculateChainOptions = (
  options: OptionFunc[] | undefined | null,
  args: any[],
) => Record<string, any>

export const calculateChainOptions: CalculateChainOptions = (options, args) => {
  const result = {}
  if (!options || isEmpty(options)) return result

  return options.reduce((acc, item) => merge(acc, item(...args)), result)
}

// --------------------------------------------------------
// generate theme
// --------------------------------------------------------
/**
 * Generates the final theme object by starting with the base theme
 * and merging in dimension-specific theme slices based on the current
 * rocketstate (active dimension values). Supports multi-key dimensions.
 *
 * Transform dimensions (marked with `transform: true`) are evaluated last.
 * Their values are functions that receive the fully accumulated theme and
 * return overrides — enabling derived styles like "outlined" or "inversed".
 */
export type GetTheme = (params: {
  rocketstate: Record<string, string | string[]>
  themes: Record<string, Record<string, any>>
  baseTheme: Record<string, any>
  transformKeys?: Partial<Record<string, true>>
  /** App theme from context — passed to transform dimension callbacks. */
  appTheme?: Record<string, any>
  /** The `.params()` slice; merged after the single-value dimensions, before the first multi-value one. */
  params?: Record<string, any> | undefined
  multiKeys?: Partial<Record<string, true>> | undefined
  /** The mode a transform's `mode(light, dark)` pairs resolve to. */
  mode?: 'light' | 'dark'
  /** The definition's `.config({ inversed })`. */
  inversed?: boolean | undefined
}) => Record<string, unknown>

// Shared empty object for pseudo-state defaults — allocated once, reused by
// every getTheme call. Frozen to prevent accidental mutation.
const EMPTY_PSEUDO: Record<string, never> = Object.freeze({}) as Record<string, never>

export const getTheme: GetTheme = ({
  rocketstate,
  themes,
  baseTheme,
  transformKeys,
  appTheme,
  params,
  multiKeys,
  mode = 'light',
  inversed,
}) => {
  // Spread baseTheme into result — this is unavoidable (we must not mutate
  // the cached baseTheme). But we merge dimension slices in-place onto
  // finalTheme instead of creating a new {} target each merge() call.
  const finalTheme: Record<string, any> = { ...baseTheme }
  type TransformFn = (
    currentTheme: Record<string, any>,
    currentAppTheme: Record<string, any>,
    mode: typeof themeModeCallback,
    cssFn: typeof config.css,
  ) => Record<string, any>
  const deferredTransforms: TransformFn[] = []

  // Order: base theme → single-value dimensions (state, size, variant) →
  // params → multi-value dimensions (multiple; a look can still override a
  // parameter) → transform dimensions last.
  let pendingParams = params

  for (const key in rocketstate) {
    if (pendingParams && multiKeys?.[key]) {
      mergeTheme(finalTheme, pendingParams, appTheme)
      pendingParams = undefined
    }

    const value = rocketstate[key]
    if (value == null) continue
    const keyTheme: Record<string, any> = themes[key] ?? {}
    const isTransform = transformKeys?.[key]

    const mergeValue = (item: string) => {
      const val = keyTheme[item]
      if (val == null) return

      if (isTransform && typeof val === 'function') {
        deferredTransforms.push(val as TransformFn)
      } else {
        // Merge in-place onto finalTheme — avoids allocating a fresh {}
        // as merge target on every dimension slice.
        mergeTheme(finalTheme, val, appTheme)
      }
    }

    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) mergeValue(value[i] as string)
    } else {
      mergeValue(value as string)
    }
  }

  if (pendingParams) mergeTheme(finalTheme, pendingParams, appTheme)

  // Apply transform dimension values last with the fully accumulated theme.
  // Their result was not part of the per-mode walk over the slices, so its
  // `mode()` pairs resolve here (a CSS-variables pair is a string already).
  for (let i = 0; i < deferredTransforms.length; i++) {
    const slice = deferredTransforms[i]!(finalTheme, appTheme ?? {}, modeFactory(inversed), config.css)
    mergeTheme(finalTheme, getThemeByMode(slice, mode), appTheme)
  }

  // Ensure pseudo-state keys always exist as objects so .styles() can
  // destructure without defaults: const { hover, focus, ... } = $rocketstyle
  // Uses a frozen shared empty object instead of allocating 6 new {} per call.
  finalTheme.hover ??= EMPTY_PSEUDO
  finalTheme.focus ??= EMPTY_PSEUDO
  finalTheme.active ??= EMPTY_PSEUDO
  finalTheme.disabled ??= EMPTY_PSEUDO
  finalTheme.pressed ??= EMPTY_PSEUDO
  finalTheme.readOnly ??= EMPTY_PSEUDO

  return finalTheme
}

// --------------------------------------------------------
// resolve theme by mode
// --------------------------------------------------------
/**
 * Recursively traverses a theme object and resolves any `themeModeCallback`
 * functions to their concrete light or dark values for the given mode.
 */
export type GetThemeByMode = (
  object: Record<string, any>,
  mode: 'light' | 'dark',
) => Partial<{
  baseTheme: Record<string, unknown>
  themes: Record<string, unknown>
}>

export const getThemeByMode: GetThemeByMode = (object, mode) => {
  // Recursive theme walker — `for...in` avoids the per-node
  // `Object.keys` array allocation that the prior reduce paid. Called
  // from inside cached `LocalThemeManager` WeakMap tiers (one per
  // theme/mode transition), so the win is smaller than per-render
  // helpers but the pattern is consistent. Ported from vitus-labs
  // `00fdadc2`.
  const acc: Record<string, any> = {}
  for (const key in object) acc[key] = resolveByMode(object[key], mode)
  return acc
}

const isTemplate = (v: unknown): v is CSSResult =>
  v !== null && typeof v === 'object' && 'strings' in v && 'values' in v

// An ARRAY (a mobile-first responsive value) stays an array: walked as an
// object it came out as `{ 0: …, 1: … }`, which unistyle reads as a
// breakpoint map without breakpoint keys, so the value was silently dropped.
const resolveByMode = (value: unknown, mode: 'light' | 'dark'): unknown => {
  if (Array.isArray(value)) return value.map((item) => resolveByMode(item, mode))
  if (isObj(value)) return getThemeByMode(value, mode)
  // The value of a pair can have pairs in it.
  if (isModeCallback(value)) return resolveByMode((value as (m: string) => unknown)(mode), mode)
  if (isTemplate(value)) {
    // A function in a template gets the props and can return a pair as well.
    const values = value.values.map((item) =>
      typeof item === 'function' && !isModeCallback(item)
        ? (props: Record<string, unknown>) => resolveByMode(item(props), mode) as Interpolation
        : (resolveByMode(item, mode) as Interpolation),
    )

    return values.every((item, i) => item === value.values[i]) ? value : config.css(value.strings, ...values)
  }

  return value
}
