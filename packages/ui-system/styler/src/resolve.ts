/**
 * Interpolation resolver: converts tagged template strings + values into a
 * final CSS string. Handles nested CSSResults, arrays, functions, and
 * primitive values.
 */

import type { KeyframesResult } from './keyframes'
import type { DefaultTheme } from './theme-context'

// Dev-time counter sink — populated by `@pyreon/perf-harness` on install().
// Guarded on call sites with `process.env.NODE_ENV !== 'production'` so prod bundles
// tree-shake the entire reference. No cross-package import, no publish surface.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * Props passed to interpolation functions inside tagged templates.
 * Generic `P` allows consumers to type their custom props (e.g. transient $-prefixed):
 *
 * @example
 * styled('div')<{ $color: string }>`
 *   background: ${(props) => props.$color}; // props.$color is typed!
 * `
 */
export type StyledProps<P extends object = Record<string, unknown>> = P & {
  theme?: DefaultTheme & Record<string, unknown>
}

export type Interpolation<P extends object = Record<string, unknown>> =
  | string
  | number
  | boolean
  | null
  | undefined
  | CSSResult
  | KeyframesResult
  | Interpolation<P>[]
  | ((props: StyledProps<P>) => Interpolation<P>)

/**
 * Lazy representation of a `css` tagged template. Stores the raw template
 * strings and interpolation values without resolving them. Resolution is
 * deferred until a styled component renders (or until explicitly resolved).
 */
export class CSSResult {
  /**
   * Memoized result of `isDynamic(this)`. Populated on first access from
   * `shared.ts#isDynamic`. CSSResult instances are typically created once
   * at module load (one per `css\`...\`` literal) and reused everywhere —
   * a `styled()` component, a `useCSS` consumer, a nested interpolation,
   * etc. Lazy-cache avoids rescanning whole sub-trees on every consumer.
   * Ported from vitus-labs `c483cabc`.
   */
  _isDynamic: boolean | undefined = undefined

  /**
   * Memoized resolved CSS string for STATIC CSSResults — populated by
   * `resolveValue` the first time a known-static nested CSSResult is
   * resolved. Safe because props don't affect output when there are no
   * function interpolations. Skipped for dynamic CSSResults (the resolved
   * string depends on props each call). Common pattern: a shared static
   * snippet interpolated into many dynamic components — pre-cache, that
   * snippet was re-resolved per-render of every consumer. Ported from
   * vitus-labs `754cd203`; measured upstream: 2.6M→6.5M ops/s (+149%,
   * ~2.5× speedup on the 8-repeated-resolve micro).
   */
  _staticResolved: string | undefined = undefined

  constructor(
    readonly strings: TemplateStringsArray,
    readonly values: Interpolation[],
  ) {}

  /** Resolve with empty props — useful for static templates, testing, and debugging. */
  toString(): string {
    return resolve(this.strings, this.values, {})
  }
}

/** Resolve a tagged template's strings + values into a final CSS string. */
export const resolve = (
  strings: TemplateStringsArray,
  values: Interpolation[],
  props: Record<string, any>,
): string => {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('styler.resolve')
  // Tagged templates guarantee strings.length === values.length + 1,
  // so strings[0] and strings[i+1] are always defined — no ?? needed.
  let result = strings[0] as string
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    const s = strings[i + 1] as string
    // Inline the most common value types to avoid function call overhead.
    if (typeof v === 'function') {
      const r = v(props)
      result +=
        (typeof r === 'string'
          ? r
          : r == null || r === false || r === true
            ? ''
            : resolveValue(r as Interpolation, props)) + s
    } else if (v == null || v === false || v === true) {
      result += s
    } else if (typeof v === 'string') {
      result += v + s
    } else if (typeof v === 'number') {
      result += v + s
    } else {
      result += resolveValue(v, props) + s
    }
  }
  return result
}

/** The start of a custom property: two dashes, the rest of its name and the colon. */
const CUSTOM_PROPERTY = /^--(?:\\[^]|[^\\:])*:/

/**
 * Normalize resolved CSS text for strict `insertRule` compatibility.
 *
 * Single-pass scanner that handles all cleanup in one traversal:
 * - Strips block comments and line comments, not in a string or an unquoted
 *   `url(…)`: there `//` and `/*` are text (`url(//cdn.example.com/a.png)`)
 * - Collapses whitespace to single spaces
 * - Removes redundant semicolons: those with nothing in front of them since the
 *   last `;`, `{` or `}`. The braces in the value of a declaration are part of
 *   the value, so the `;` after `--x: {a:b}` stays
 * - Trims leading/trailing whitespace
 */
const normCache = new Map<string, string>()
/** Clear the normalizeCSS cache (called during HMR cleanup). */
export const clearNormCache = () => normCache.clear()

export const normalizeCSS = (css: string): string => {
  const cached = normCache.get(css)
  if (cached !== undefined) return cached

  const len = css.length
  // Output is built by COPYING VERBATIM RUNS (`css.slice(runStart, i)`) rather
  // than appending one char at a time — the same `charCodeAt`-read /
  // slice-append discipline the sibling scanners in this file already use
  // (per-char `out += css[i]` allocates a fresh 1-char string every iteration
  // AND leaves the result a rope that `hash()` / the insertCache must flatten).
  // When nothing is skipped or inserted the input is returned by IDENTITY (no
  // allocation, no rope) — the common case for machine-generated CSS.
  let out = ''
  let runStart = 0 // start of the current verbatim run pending copy
  let modified = false // did we skip/insert/collapse anything vs the input?
  let space = false // pending space to emit before next non-whitespace char
  let last = 0 // charCode of last char written to output (0 = nothing yet)
  let inside = 0 // charCode that ends the string or unquoted url( the scan is in (0 = in none)
  let escaped = false // is this char the one after a `\`?
  let start = -1 // where the current declaration or selector starts (-1 = nothing of it yet)
  let depth = 0 // open braces in the value of a declaration
  let colon = false // is the last char a `:` that is not escaped?

  for (let i = 0; i < len; i++) {
    const c = css.charCodeAt(i)
    const plain = inside === 0 && !escaped // not in a string or url(, not escaped

    if (escaped) escaped = false
    else if (c === 92 /* \ */) escaped = true
    else if (inside === 0) {
      if (c === 34 /* " */ || c === 39 /* ' */) inside = c
      else if (c === 40 /* ( */ && css.slice(i - 3, i).toLowerCase() === 'url') inside = 41 /* ) */
    } else if (c === inside || (c === 10 /* \n */ && inside !== 41)) inside = 0
    // `url("` holds a string.
    else if (last === 40 /* ( */ && inside === 41 && (c === 34 || c === 39)) inside = c

    // /* block comment */
    if (inside === 0 && c === 47 /* / */ && css.charCodeAt(i + 1) === 42 /* * */) {
      if (i > runStart) out += css.slice(runStart, i)
      modified = true
      const end = css.indexOf('*/', i + 2)
      i = end === -1 ? len : end + 1
      runStart = i + 1
      space = true
      continue
    }

    // // line comment (but not :// in URLs)
    if (inside === 0 && c === 47 /* / */ && css.charCodeAt(i + 1) === 47 /* / */ && last !== 58 /* : */) {
      if (i > runStart) out += css.slice(runStart, i)
      modified = true
      const nl = css.indexOf('\n', i + 2)
      i = nl === -1 ? len : nl
      runStart = i + 1
      space = true
      continue
    }

    // Whitespace → collapse (flush the run before it, resume after it)
    if (c === 32 || c === 9 || c === 10 || c === 13 || c === 12) {
      if (i > runStart) out += css.slice(runStart, i)
      modified = true
      runStart = i + 1
      space = true
      continue
    }

    // Semicolon → skip if it ends nothing
    if (c === 59 /* ; */ && plain) {
      if (start === -1) {
        if (i > runStart) out += css.slice(runStart, i)
        modified = true
        runStart = i + 1
        continue
      }
      // Kept `;`: drops any pending space (matches the original), stays in the run.
      space = false
      last = 59
      if (depth === 0) start = -1
      colon = false
      continue
    }

    // Regular char — emit pending space (but not at start of output). The char
    // itself continues the current run (runStart already points at/ before it).
    if (space && last !== 0) {
      if (i > runStart) out += css.slice(runStart, i)
      out += ' '
      modified = true
      runStart = i
    }
    space = false
    last = c

    if (plain && (c === 123 /* { */ || c === 125) /* } */) {
      if (depth > 0) depth += 124 - c
      // Braces open a value after `name:` (no selector ends with a colon), and
      // anywhere in the value of a custom property.
      else if (c === 123 && (colon || CUSTOM_PROPERTY.test(css.slice(start, i)))) depth = 1
      else start = -1
    } else if (start === -1) start = i
    colon = plain && c === 58 /* : */
  }
  if (!modified) {
    out = css // identity — nothing was skipped/inserted; return the input as-is
  } else if (len > runStart) {
    out += css.slice(runStart, len)
  }

  // Evict oldest ~10% to prevent memory leaks without cliff-edge drop
  if (normCache.size > 2000) {
    let count = 0
    for (const key of normCache.keys()) {
      if (count >= 200) break
      normCache.delete(key)
      count++
    }
  }
  normCache.set(css, out)

  return out
}

export const resolveValue = (value: Interpolation, props: Record<string, any>): string => {
  // null, undefined, false, true → empty (enables conditional: ${cond && css`...`})
  if (value == null || value === false || value === true) return ''

  // function interpolation → call with props/theme context, resolve result
  if (typeof value === 'function') return resolveValue(value(props) as Interpolation, props)

  // nested CSSResult → recursively resolve, with static-result memoization.
  // When `_isDynamic === false` (populated by shared.ts#isDynamic at styled
  // component creation), the resolved string is independent of props and can
  // be cached on the instance. Saves re-walking strings/values for every
  // consumer of a shared static snippet. Ported from vitus-labs `754cd203`;
  // measured upstream: ~2.5× speedup on 8-repeated-resolve micro.
  if (value instanceof CSSResult) {
    if (value._isDynamic === false) {
      if (value._staticResolved === undefined) {
        value._staticResolved = resolve(value.strings, value.values, {})
      }
      return value._staticResolved
    }
    return resolve(value.strings, value.values, props)
  }

  // array of results (e.g. from makeItResponsive's breakpoints.map())
  if (Array.isArray(value)) {
    let arrayResult = ''
    for (let i = 0; i < value.length; i++) {
      arrayResult += resolveValue(value[i], props)
    }
    return arrayResult
  }

  return String(value)
}
