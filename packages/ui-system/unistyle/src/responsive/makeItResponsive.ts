import { isEmpty, type PyreonTheme } from '@pyreon/ui-core'
import type createMediaQueries from './createMediaQueries'
import normalizeTheme from './normalizeTheme'
import optimizeBreakpointDeltas from './optimizeBreakpointDeltas'
import optimizeTheme from './optimizeTheme'
import type sortBreakpoints from './sortBreakpoints'
import { breakpointsFor } from './themeBreakpoints'
import transformTheme from './transformTheme'

type Css = (strings: TemplateStringsArray, ...values: any[]) => any

/** A `css` template result: the strings and values it was made of. */
const isTemplateResult = (value: object): value is { values: unknown[] } =>
  'strings' in value && 'values' in value && Array.isArray(value.values)

/**
 * Whether a function is anywhere inside a value that goes into a template. It
 * is called with the props of the element, so the text is not known before.
 * Nothing but templates and lists is looked into: the engine writes other
 * objects with `String()`. Too deep to follow counts as yes.
 */
const holdsFunction = (value: unknown, depth = 0): boolean => {
  if (typeof value === 'function' || depth > 32) return true
  if (typeof value !== 'object' || value === null) return false
  const inner = Array.isArray(value) ? value : isTemplateResult(value) ? value.values : []

  return inner.some((item) => holdsFunction(item, depth + 1))
}

/**
 * The CSS text of a styles-callback result, for the delta step. `null` when it
 * cannot be known here: a function inside needs the props of the element, and
 * the object of another engine has no text of its own ("[object Object]"). The
 * caller then writes every breakpoint in full, and the engine resolves it.
 */
const stringifyResult = (result: unknown): string | null => {
  if (result == null || typeof result === 'boolean') return ''
  if (typeof result === 'string') return result
  if (holdsFunction(result)) return null
  const text = String(result)

  return text.includes('[object ') ? null : text
}

type CustomTheme = Record<string, unknown>

type Theme = Partial<{
  rootSize: number
  breakpoints: Record<string, number>
  __PYREON__: Partial<{
    media: ReturnType<typeof createMediaQueries>
    sortedBreakpoints: ReturnType<typeof sortBreakpoints>
  }>
}> &
  CustomTheme

// Default tightened from `any` to `Partial<Record<string, unknown>>` so
// un-typed callers (`MakeItResponsiveStyles` with no generic) get strict
// `unknown` per key — forcing narrowing at the access site. Every shipped
// caller now passes an explicit theme shape:
//   - coolgrid Container/Row/Col: `Pick<StyledTypes, 'width' | 'extraStyles'>`
//   - elements Wrapper/Content/Text: `ThemeProps` (per helper)
// The constraint stays `Partial<Record<string, any>>` (not `unknown`) so
// strict generic arguments with named keys (e.g. `Partial<{ direction:
// ContentDirection; ... }>`) continue to satisfy it.
export type MakeItResponsiveStyles<
  T extends Partial<Record<string, any>> = Partial<Record<string, unknown>>,
> = ({
  theme,
  css,
  rootSize,
  globalTheme,
}: {
  theme: T
  css: Css
  rootSize?: number | undefined
  globalTheme?: Record<string, unknown> | undefined
  // The trailing `| any` collapsed the whole union to `any`. Every styles
  // callback in the system returns either a `cssFn` template result
  // (`ReturnType<typeof css>`) or an empty string for "no styles" — the
  // tightened union captures both shapes exactly.
}) => ReturnType<typeof css> | string

export type MakeItResponsive = ({
  theme,
  key,
  css,
  styles,
  normalize,
}: {
  theme?: CustomTheme
  key?: string
  css: Css
  styles: MakeItResponsiveStyles
  normalize?: boolean
  // Inner props (the `key`-indexed read) carries arbitrary entries the
  // outer styled component spreads — `unknown` is honest at this boundary
  // (callers narrow via the `key` lookup at line 112). The function body
  // returns `''`, a `css`-tagged result, a memoized `unknown[]` (cached
  // per-breakpoint render array), or a fresh `unknown[]` from the
  // `bps.map(...)` path.
}) => (props: { theme?: Theme; [prop: string]: unknown }) => ReturnType<Css> | string | unknown[]

/**
 * Per-internal-theme cache:
 *  - `optimized`: the per-breakpoint theme object (`{ xs: {...}, md: {...} }`)
 *    after `normalize → transform → optimize`. Reused as long as the same
 *    `sortedBreakpoints` reference is passed in.
 *  - `rendered`: memoized FINAL output (array of media-wrapped CSSResults),
 *    keyed by the outer `theme` reference. Hit when the same internal theme
 *    AND the same outer theme render again — which is the common case when
 *    the provider value is stable. Avoids re-running renderStyles +
 *    optimizeBreakpointDeltas on every parent re-render.
 */
interface ThemeCacheEntry {
  breakpoints: unknown
  optimized: Record<string, Record<string, unknown>>
  rendered?: WeakMap<object, unknown[]> | undefined
}

type ThemeCache = WeakMap<object, ThemeCacheEntry>

// The output depends on the styles callback and on `normalize` too, so two
// components that are given one theme object do not share an entry.
const normalizedCaches = new WeakMap<object, ThemeCache>()
const plainCaches = new WeakMap<object, ThemeCache>()

const cacheFor = (styles: object, normalize: boolean): ThemeCache => {
  const caches = normalize ? normalizedCaches : plainCaches
  let cache = caches.get(styles)
  if (!cache) caches.set(styles, (cache = new WeakMap()))

  return cache
}

// One object, because the caches here have the theme as their key.
const NO_THEME: Theme = {}

/**
 * Core responsive engine used by every styled component in the system.
 *
 * Returns a styled-components interpolation function that:
 * 1. Reads the component's theme prop (via `key` or direct `theme`)
 * 2. Takes the breakpoints of the enriched theme. A theme without them needs
 *    some only when a value is given per breakpoint (`breakpointsFor`); single
 *    values alone render as plain CSS
 * 3. With breakpoints → normalizes, transforms (property-per-breakpoint →
 *    breakpoint-per-property), optimizes (deduplicates identical breakpoints),
 *    deltas the per-breakpoint output against the mobile-first cascade
 *    (drops re-emitted unchanged declarations), and wraps each non-empty
 *    breakpoint's deltas in the appropriate `@media` query. Writes every
 *    breakpoint in full if the text of one is only known with the props of the
 *    element.
 */
const makeItResponsive: MakeItResponsive = ({
  theme: customTheme,
  key = '',
  css,
  styles,
  normalize = true,
}) => {
  const themeCache = cacheFor(styles, normalize)

  return (props) => {
    // Read `theme` and `props[key]` directly. A `{ theme, ...props }` rest
    // spread ENUMERATES every prop, and the styler's class cache treats styles
    // that enumerate props as depending on all of them, so it stopped caching
    // every component styled through here (each warm mount re-resolved).
    const theme = props.theme === undefined ? NO_THEME : props.theme
    // `props[key]` carries a styled-component-injected theme prop whose
    // shape is determined by the styles callback's generic — opaque from
    // here. The outer `MakeItResponsive` props index signature is
    // `[prop: string]: unknown` (tightened from `any`); cast to the shape
    // the downstream pipeline expects so the rest of the body retains
    // strict typing without per-call casts.
    const internalTheme = (customTheme || props[key]) as Record<string, unknown>

    // if no theme is defined, return empty object
    if (isEmpty(internalTheme)) return ''

    // Read the three fields we always need directly. The `...restTheme`
    // rest-spread shallow-copies the ENTIRE provider theme (dozens of keys:
    // colors, space, fonts, radii, …) and is consumed ONLY inside
    // `renderStyles`. Building it here charged that full copy even on the
    // rendered-cache-HIT path below (which returns before any `renderStyles`
    // call) — the exact path the cache exists to keep cheap. Defer it behind a
    // lazy getter so a cache hit never pays for it.
    const outerTheme = theme as Theme
    const { rootSize, breakpoints, __PYREON__ } = outerTheme
    let _restTheme: Record<string, unknown> | undefined
    const getRestTheme = (): Record<string, unknown> => {
      if (_restTheme === undefined) {
        const { rootSize: _r, breakpoints: _b, __PYREON__: _p, ...rest } = outerTheme
        _restTheme = rest
      }

      return _restTheme
    }

    const renderStyles = (styleTheme: Record<string, unknown>): ReturnType<typeof styles> =>
      styles({ theme: styleTheme, css, rootSize, globalTheme: getRestTheme() })

    const ready =
      isEmpty(breakpoints) || isEmpty(__PYREON__)
        ? breakpointsFor(outerTheme as PyreonTheme, internalTheme)
        : __PYREON__

    // Single values only, and no breakpoints to put them under.
    if (!ready) {
      return css`
        ${renderStyles(internalTheme)}
      `
    }

    const { media, sortedBreakpoints } = ready

    let optimizedTheme: Record<string, Record<string, unknown>>
    const entry = themeCache.get(internalTheme)
    const breakpointsMatch = entry?.breakpoints === sortedBreakpoints

    // Full-render cache: same internal theme + same outer theme → return
    // the previous render's output verbatim. CSSResult instances are
    // immutable so reusing them is safe.
    if (entry && breakpointsMatch && entry.rendered) {
      const memoized = entry.rendered.get(theme as object)
      if (memoized) return memoized
    }

    if (entry && breakpointsMatch) {
      optimizedTheme = entry.optimized
    } else {
      let helperTheme = internalTheme

      /* v8 ignore start — defensive `sortedBreakpoints ?? []` fallbacks; breakpoints always set in real usage */
      if (normalize) {
        helperTheme = normalizeTheme({
          theme: internalTheme,
          breakpoints: sortedBreakpoints ?? [],
        })
      }

      const transformedTheme = transformTheme({
        theme: helperTheme,
        breakpoints: sortedBreakpoints ?? [],
      })

      optimizedTheme = optimizeTheme({
        theme: transformedTheme,
        breakpoints: sortedBreakpoints ?? [],
      })
      /* v8 ignore stop */

      themeCache.set(internalTheme, {
        breakpoints: sortedBreakpoints,
        optimized: optimizedTheme,
        // Preserve any pre-existing rendered cache when re-entering with a
        // changed sortedBreakpoints reference — usually unreachable because
        // breakpoints come from a stable provider value, but the explicit
        // handling avoids a memory cliff in tests / HMR.
        rendered: entry?.rendered,
      })
    }

    /* v8 ignore next — defensive `sortedBreakpoints ?? []` fallback */
    const bps = sortedBreakpoints ?? []

    // Render every breakpoint once, then try to read the results as text, so
    // the delta step can compare them property by property. If one has no text
    // yet, all are handed to the engine as they are.
    const rendered = bps.map((item: string) => {
      const breakpointTheme = optimizedTheme[item]
      /* v8 ignore next — defensive null-theme/media guard */
      return breakpointTheme && media ? renderStyles(breakpointTheme) : ''
    })
    const texts = rendered.map(stringifyResult)
    const parts = texts.includes(null) ? rendered : optimizeBreakpointDeltas(texts as string[])

    const result: unknown[] = bps.map((item: string, i: number) => {
      const part = parts[i]
      /* v8 ignore next — defensive null-media guard */
      if (!part || !media) return ''
      return parts === rendered
        ? (media as Record<string, any>)[item]`
          ${part};
        `
        : (media as Record<string, any>)[item]`${part}`
    })

    // Memoize the final rendered output by outer theme reference. Stable
    // theme + stable internal theme → future renders return immediately.
    // Invariant: by this point themeCache always has an entry for
    // internalTheme — earlier paths either hit the rendered-cache and
    // returned, or wrote one via themeCache.set above.
    const cacheEntry = themeCache.get(internalTheme)
    // Invariant (see comment above): cacheEntry is always present here — every
    // path either returned from the rendered-cache hit or wrote a themeCache
    // entry. The falsy `else` is a defensive guard the normal flow never hits.
    /* v8 ignore else */
    if (cacheEntry) {
      if (!cacheEntry.rendered) cacheEntry.rendered = new WeakMap()
      cacheEntry.rendered.set(theme as object, result)
    }

    return result
  }
}

export default makeItResponsive
