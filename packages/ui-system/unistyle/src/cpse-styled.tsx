import { h } from '@pyreon/core'
import type { ClassValue, ComponentFn, VNode, VNodeChild } from '@pyreon/core'
import { renderEffect } from '@pyreon/reactivity'
import { buildProps, normalizeCSS, sheet, useThemeAccessor } from '@pyreon/styler'
import { isEmpty } from '@pyreon/ui-core'
import defaults from './responsive/breakpoints'
import createMediaQueries from './responsive/createMediaQueries'
import sortBreakpoints from './responsive/sortBreakpoints'
import styles from './styles/styles/index'
import type { InnerTheme } from './styles/styles/types'

/**
 * `cpseStyled` — a styled primitive that applies Custom-Property Style
 * Extraction (CPSE). The complete, opt-in vehicle for the engine in `cpse.ts`
 * / `styles()`'s `extractVars` mode.
 *
 * For a real rendered component, this makes styling cost **flat in style-value
 * cardinality**:
 *   - the CSS rule is value-agnostic (`gap: var(--u-…)`), so it is
 *     inserted ONCE per distinct *shape* (NOT per value), cached on
 *     the component definition — N instances with N distinct values share ONE
 *     class and pay no `styler.resolve`;
 *   - the value is delivered per-instance as an inline custom property
 *     (no `styler.resolve`, no rule insert);
 *   - dynamic (signal-driven) values update the inline custom property via a
 *     `renderEffect` — the value-agnostic class stays while the shape does.
 *
 * RESPONSIVE: array (`padding={[8, 16]}`, mobile-first) and breakpoint-object
 * (`padding={{ sm: 16 }}`) values are supported — each breakpoint emits a
 * suffixed value-agnostic rule (`padding: var(--u-<hash>-sm)`) wrapped in the
 * matching `@media`, and the instance sets every breakpoint's value inline. The
 * class stays value-agnostic (shared); the browser's media cascade selects the
 * active var. Breakpoints come from the theme (`theme.breakpoints`), falling
 * back to the default set (the `breakpoints` export).
 *
 * Opt-in (zero blast radius on the existing `styled` / `Element` /
 * `rocketstyle` paths). Auto-migrating those defaults is the staged,
 * regression-gated rollout (RFC §5).
 */
/** A single style value: scalar, a mobile-first array, or a breakpoint object. */
export type ResponsiveValue<T> = T | T[] | Record<string, T>

/** `InnerTheme` with every leaf allowed to be responsive (array / bp-object). */
export type ResponsiveStyleTheme = {
  [K in keyof InnerTheme]?: ResponsiveValue<NonNullable<InnerTheme[K]>>
}

export interface CpseStyledProps {
  /** Style values, static or a signal accessor (the dynamic path). Values may
   * be scalar, a mobile-first array, or a breakpoint object. */
  styles?: ResponsiveStyleTheme | (() => ResponsiveStyleTheme) | undefined
  /** px→rem base for value conversion. Defaults to `theme.rootSize` ?? 16. */
  rootSize?: number | undefined
  /** Breakpoint map (name→min-width px) for responsive values. Defaults to
   * `theme.breakpoints`, then to the default set (the `breakpoints` export). */
  breakpoints?: Record<string, number> | undefined
  class?: ClassValue | (() => ClassValue)
  ref?: ((node: Element | null) => void) | { current: Element | null } | undefined
  children?: unknown
  [key: string]: unknown
}

const RESERVED = new Set(['styles', 'rootSize', 'breakpoints', 'ref', 'children'])

/** A value is responsive if it's a mobile-first array or a breakpoint object
 * (a `var(--x)` / plain string is NOT — strings are scalar). */
const isResponsiveValue = (v: unknown): boolean =>
  Array.isArray(v) || (v != null && typeof v === 'object')

const isResponsiveTheme = (t: ResponsiveStyleTheme): boolean => {
  for (const k in t) if (isResponsiveValue((t as Record<string, unknown>)[k])) return true
  return false
}

/** Expand a responsive theme into per-breakpoint flat themes (only the
 * breakpoints that change a value). Mobile-first arrays map index→
 * sorted-breakpoint; breakpoint objects map by key; scalars land on the base.
 * Each one has the last value of every key, as in `makeItResponsive`: its rules
 * come later in the CSS, so a whole alone would win over a side from before. */
function expandResponsive(
  t: ResponsiveStyleTheme,
  sorted: string[],
): Map<string, Record<string, unknown>> {
  const perBp = new Map<string, Record<string, unknown>>()
  const put = (bp: string, prop: string, val: unknown): void => {
    let m = perBp.get(bp)
    if (!m) {
      m = {}
      perBp.set(bp, m)
    }
    m[prop] = val
  }
  const rec = t as Record<string, unknown>
  for (const prop in rec) {
    const v = rec[prop]
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length && i < sorted.length; i++) {
        if (v[i] != null) put(sorted[i]!, prop, v[i])
      }
    } else if (v != null && typeof v === 'object') {
      for (const bp in v as Record<string, unknown>) {
        const bv = (v as Record<string, unknown>)[bp]
        if (sorted.includes(bp) && bv != null) put(bp, prop, bv)
      }
    } else {
      put(sorted[0]!, prop, v) // scalar inside a responsive theme → base breakpoint
    }
  }
  let last: Record<string, unknown> = {}
  for (const bp of sorted) {
    const own = perBp.get(bp)
    if (own) perBp.set(bp, (last = Object.assign({}, last, own)))
  }

  return perBp
}

/** What `styles()` embeds in a template, as text: strings, lists of them, and `extendCss` as a function. */
const written = (value: unknown): string => {
  if (Array.isArray(value)) return value.map(written).join('')
  if (typeof value === 'function') return written(value(text))

  return value == null || typeof value === 'boolean' ? '' : String(value)
}

/** A `css` that joins a template at once. No theme and no props are read in it. */
const text = (strings: TemplateStringsArray, ...values: unknown[]): string =>
  strings.reduce((all, part, i) => all + part + written(values[i]), '')

// Two shapes differ in their properties, or in a value that is no custom property
// (`var(--x)`, an address), so an app can have any number of them.
const MAX_SHAPES = 500

export function cpseStyled(tag: string): ComponentFn<CpseStyledProps> {
  // Per-definition cache: the rules with their custom properties → className.
  // The values are not in it, so instances that differ only in them share one.
  const classByShape = new Map<string, string>()

  const classFor = (shape: string, rules: () => string): string => {
    let className = classByShape.get(shape)
    // `isLive`: re-insert when the sheet evicted the rule behind the name.
    if (className === undefined || !sheet.isLive(className)) {
      const all = normalizeCSS(rules())
      className = all.length > 0 ? sheet.insert(all) : ''
      if (classByShape.size >= MAX_SHAPES) classByShape.clear()
      classByShape.set(shape, className)
    }
    // A shape-cache hit skips `insert()`; mark the class used by the
    // active SSR request (no-op on the client — see `sheet.markUsed`).
    sheet.markUsed(className)

    return className
  }

  /** The values of the instance (always), and the class they share (inserted on the first sighting of a shape). */
  const resolve = (
    styleTheme: ResponsiveStyleTheme,
    rootSize: number,
    breakpoints: Record<string, number>,
  ): { className: string; vars: Record<string, string> } => {
    const vars: Record<string, string> = {}

    if (!isResponsiveTheme(styleTheme)) {
      // Flat (scalar) fast path.
      const shape: string = styles({ theme: styleTheme as InnerTheme, css: text, rootSize, extractVars: vars })

      return { className: classFor(shape, () => shape), vars }
    }

    // Responsive path: per-breakpoint value-agnostic rules + @media wrapping.
    const sorted = sortBreakpoints(breakpoints) as string[]
    const perBp = expandResponsive(styleTheme, sorted)
    const parts: [string, string][] = []
    for (const bp of sorted) {
      const flat = perBp.get(bp)
      if (!flat || Object.keys(flat).length === 0) continue
      // Suffix every breakpoint (incl. base) so each gets a distinct var; the
      // base breakpoint's media wrapper (min-width 0) emits no @media.
      parts.push([bp, styles({ theme: flat as InnerTheme, css: text, rootSize, extractVars: vars, breakpoint: bp })])
    }
    const shape = parts.map(([bp, rules]) => `${breakpoints[bp]! / rootSize}em:${rules}`).join('|')
    const className = classFor(shape, () => {
      const mq = createMediaQueries({ breakpoints, rootSize, css: text }) as Record<string, typeof text>

      return parts.map(([bp, rules]) => mq[bp]!`${rules}`).join('\n')
    })

    return { className, vars }
  }

  return (props: CpseStyledProps): VNode => {
    const theme = (useThemeAccessor()() ?? {}) as { rootSize?: number; breakpoints?: Record<string, number> }
    const rootSize = props.rootSize ?? theme.rootSize ?? 16
    const own = props.breakpoints ?? theme.breakpoints
    const breakpoints = own && !isEmpty(own) ? own : defaults.breakpoints
    const stylesProp = props.styles
    const isDynamic = typeof stylesProp === 'function'
    const getTheme = (): ResponsiveStyleTheme =>
      isDynamic ? (stylesProp as () => ResponsiveStyleTheme)() : ((stylesProp as ResponsiveStyleTheme) ?? {})

    const first = resolve(getTheme(), rootSize, breakpoints)
    // Merges the class and forwards arbitrary HTML props, live ones included
    // (everything except the reserved CPSE keys).
    // With other values the shape can be another one. Then the class is swapped on
    // the element below, and a class binding of the user reads the current one.
    let { className } = first
    const rest = buildProps(props, isDynamic ? () => className : className, true, (key) => !RESERVED.has(key))

    let el: HTMLElement | null = null
    // Browser-only mount plumbing: the ref fires + inline vars patch only on
    // a real runtime-dom mount — exercised by cpse-styled.browser.test.tsx
    // (render / DYNAMIC signal-update specs) in real Chromium; the node suite
    // proves the SSR input shape (cpse-styled-ssr.test.ts) instead.
    /* v8 ignore start */
    const applyVars = (vars: Record<string, string>): void => {
      if (!el) return
      for (const k in vars) el.style.setProperty(k, vars[k]!)
    }

    const ref = (node: Element | null): void => {
      el = node as HTMLElement | null
      if (el) applyVars(first.vars)
      const userRef = props.ref
      if (typeof userRef === 'function') userRef(node)
      else if (userRef && typeof userRef === 'object') userRef.current = node
    }

    // Dynamic path: re-extract vars on signal change and patch the inline
    // custom properties in place.
    if (isDynamic) {
      renderEffect(() => {
        const next = resolve(getTheme(), rootSize, breakpoints) // tracks the signal
        applyVars(next.vars)
        if (next.className === className) return
        if (className) el?.classList.remove(className)
        if (next.className) el?.classList.add(next.className)
        className = next.className
      })
    }
    /* v8 ignore stop */

    // `style: first.vars` carries the initial values for SSR + first paint
    // (custom-property names survive both runtime-dom `applyStyleProp` and the
    // SSR `normalizeStyle` `--`-guard). The renderEffect keeps them current on
    // the client for the dynamic case.
    const children: VNodeChild[] = props.children != null ? [props.children as VNodeChild] : []
    if (!('style' in rest)) rest.style = first.vars
    rest.ref = ref

    return h(tag, rest, ...children)
  }
}
