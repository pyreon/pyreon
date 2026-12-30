import { cpseRewrite } from '../../cpse'
import { values } from '../../units'
import { borderRadius, edge } from '../shorthands'
import processDescriptor, { namedDeclaration } from './processDescriptor'
import propertyMap, { type PropertyDescriptor } from './propertyMap'
import type { ITheme, InnerTheme, Theme } from './types'
import { warnUnknownKey } from './unknownKey'

// Dev-time counter sink — populated by `@pyreon/perf-harness` on install().
// No import so unistyle carries zero coupling to a private package.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

export type { ITheme, Theme as StylesTheme }

type Css = (strings: TemplateStringsArray, ...args: any[]) => any

export type Styles = ({
  theme,
  css,
  rootSize,
  globalTheme,
  extractVars,
  breakpoint,
}: {
  theme: InnerTheme
  css: Css
  rootSize?: number | undefined
  globalTheme?: Record<string, unknown> | undefined
  /**
   * CPSE (Custom-Property Style Extraction) sink. When provided, every flat
   * `prop: value` declaration is rewritten to a value-agnostic
   * `prop: var(--u-<hash>)` and the value is written into this object — so the
   * emitted CSS is value-agnostic (one shared rule) and the per-instance value
   * is delivered as an inline custom property. ABSENT ⇒ byte-identical to the
   * classic path.
   */
  extractVars?: Record<string, string> | undefined
  /** CPSE responsive: suffixes the var names so per-breakpoint values get
   * distinct custom properties (e.g. `--u-<hash>-sm`). */
  breakpoint?: string | undefined
}) => ReturnType<Css>

// ─── Theme key → descriptors ─────────────────────────────────────────────────
// `styles()` looks up the descriptors of the keys a theme has, instead of
// walking the whole list. Built on the first call: it is a pure index over
// static data, so an app that never styles anything does not pay for it.

const descriptorKeys = (d: PropertyDescriptor): readonly string[] => {
  if (d.kind === 'simple' || d.kind === 'convert') return [d.key]
  if (d.kind === 'special') return d.keys ? [d.id, ...d.keys] : [d.id]

  return Object.values(d.keys)
}

let keyToIndices: Map<string, number[]> | undefined

const buildKeyToIndices = (): Map<string, number[]> => {
  const index = new Map<string, number[]>()
  propertyMap.forEach((d, i) => {
    for (const key of descriptorKeys(d)) {
      const at = index.get(key)
      if (at) at.push(i)
      else index.set(key, [i])
    }
  })

  return index
}

/**
 * Turn a theme object (`{ padding: 16, color: 'red' }`) into CSS. Each entry of
 * the property map describes one CSS property: the theme keys it reads, the
 * name it writes and what happens to a plain number.
 *
 * The declarations come out in the order of the theme's keys, as in a
 * stylesheet: what comes later wins. A variant, a state or `extendCss` is merged
 * in after the base look, so it can replace any part of it, a shorthand included.
 *
 * Returns a `css` template result, so that makeItResponsive can embed it
 * inside the breakpoint structure. It MUST be wrapped in `css\`...\`` — NOT a
 * plain string join: the interpolation chain needs a template result for the
 * correct nesting of media queries, pseudo-selectors, and @layer wrapping.
 *
 * Each call makes a FRESH array: the result holds onto it by reference, and a
 * shared one would be cleared before the first result is resolved.
 */
// The curried unit factories depend ONLY on `rootSize` (effectively constant —
// 16 unless a consumer re-themes it), yet were rebuilt on every styles() call
// (once per breakpoint per cache-missed render). Single-slot memo keyed on
// `rootSize`: a hit reuses the three closures; a rootSize flip rebuilds them
// (degrades to the old per-call cost, never wrong). Safe as module state — each
// closure captures the rootSize it was built for, which is exactly the cache key.
let _cachedRootSize: number | undefined = -1
let _cachedCalc: (...params: any[]) => any
let _cachedShorthand: ReturnType<typeof edge>
let _cachedBorderRadius: ReturnType<typeof borderRadius>

const styles: Styles = ({ theme: t, css, rootSize, extractVars, breakpoint }) => {
  if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('unistyle.styles')

  if (rootSize !== _cachedRootSize) {
    _cachedRootSize = rootSize
    _cachedCalc = (...params: any[]) => values(params, rootSize)
    _cachedShorthand = edge(rootSize)
    _cachedBorderRadius = borderRadius(rootSize)
  }
  const calc = _cachedCalc
  const shorthand = _cachedShorthand
  const borderRadiusFn = _cachedBorderRadius

  const index = (keyToIndices ??= buildKeyToIndices())
  // `padding` and `paddingX` are read by the same descriptor
  const seen = new Set<number>()

  // Per-call fragments array — owned by the returned CSSResult.
  const fragments: unknown[] = []

  const write = (fragment: ReturnType<typeof processDescriptor>): void => {
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('unistyle.descriptor')
    fragments.push(
      extractVars && typeof fragment === 'string'
        ? cpseRewrite(fragment, extractVars, breakpoint)
        : fragment,
    )
  }

  for (const key of Object.keys(t)) {
    const at = index.get(key)
    if (!at) {
      // Any other key is a value of the component itself, read by its own styles.
      const value = t[key as `--${string}`]
      if (key.includes('-')) write(namedDeclaration(key, value))
      else if (process.env.NODE_ENV !== 'production' && value != null) warnUnknownKey(key)
      continue
    }
    for (const i of at) {
      if (seen.has(i)) continue
      seen.add(i)
      write(processDescriptor(propertyMap[i]!, t, css, calc, shorthand, borderRadiusFn))
    }
  }

  return css`
    ${fragments}
  `
}

export default styles
