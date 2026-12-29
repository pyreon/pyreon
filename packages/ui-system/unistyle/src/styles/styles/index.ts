import { cpseRewrite } from '../../cpse'
import { values } from '../../units'
import { borderRadius, edge } from '../shorthands'
import processDescriptor from './processDescriptor'
import propertyMap, { type PropertyDescriptor } from './propertyMap'
import type { ITheme, InnerTheme, Theme } from './types'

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
  if (d.kind === 'named') return [NAMED]
  if (d.kind === 'special') return d.keys ? [d.id, ...d.keys] : [d.id]

  return Object.values(d.keys)
}

// The index entry of all keys with a hyphen. A space cannot be in a theme key
// that names a property, so it meets no real key.
const NAMED = ' '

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

const byNumber = (a: number, b: number): number => a - b

/**
 * Turn a theme object (`{ padding: 16, color: 'red' }`) into CSS. Each entry of
 * the property map describes one CSS property: the theme keys it reads, the
 * name it writes and what happens to a plain number.
 *
 * The declarations come out in the order of the property map, not of the
 * theme's keys, so a specific property always wins over its shorthand.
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
  const matched: number[] = []
  for (const key of Object.keys(t)) {
    const at = index.get(key) ?? (key.includes('-') ? index.get(NAMED) : undefined)
    // Any other key is a value of the component itself, read by its own styles.
    if (at) matched.push(...at)
  }
  matched.sort(byNumber)

  // Per-call fragments array — owned by the returned CSSResult.
  const fragments: unknown[] = []

  for (let i = 0; i < matched.length; i++) {
    const at = matched[i]!
    // `padding` and `paddingX` are read by the same descriptor
    if (at === matched[i - 1]) continue
    if (process.env.NODE_ENV !== 'production') _countSink.__pyreon_count__?.('unistyle.descriptor')
    let frag = processDescriptor(propertyMap[at]!, t, css, calc, shorthand, borderRadiusFn)
    if (extractVars && typeof frag === 'string') frag = cpseRewrite(frag, extractVars, breakpoint)
    fragments.push(frag)
  }

  return css`
    ${fragments}
  `
}

export default styles
