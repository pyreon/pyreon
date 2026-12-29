import values, { type Values } from '../../units/values'
import type { BorderRadius } from '../shorthands/borderRadius'
import type { Edge } from '../shorthands/edge'
import type { PropertyDescriptor } from './propertyMap'
import type { InnerTheme } from './types'
import backgroundImageValue from './backgroundImage'

type Css = (strings: TemplateStringsArray, ...values: any[]) => any
type Calc = (...params: any[]) => ReturnType<Values>

/** Mirrors the Value / PropertyValue types used by edge and borderRadius shorthands. */
type Value = string | number | null | undefined

const toCssDecl = (css: string, v: unknown) => (v == null ? '' : `${css}: ${v};`)

const CSS_NAME = /^[\w-]*-[\w-]+$/

/** `{ '--gap': '8px' }` → `--gap: 8px;`. Values stay as given: a number may be a plain number. */
const namedDecls = (t: InnerTheme): string => {
  let out = ''
  for (const key of Object.keys(t)) {
    const v: unknown = t[key as `--${string}`]
    if (typeof v !== 'object' && typeof v !== 'function' && CSS_NAME.test(key)) {
      out += toCssDecl(key, v)
    }
  }

  return out
}

/**
 * Converts a single property descriptor + theme values into a CSS fragment.
 *
 * - `simple`  — pass-through (no unit conversion)
 * - `convert` — number→rem via `calc()`, or number→px for line widths
 * - `convert_fallback` — picks first non-null from multiple theme keys, then converts
 * - `edge`    — delegates to the edge shorthand (margin, padding, inset, border-*)
 * - `border_radius` — delegates to the border-radius shorthand
 * - `named`   — every key that is a CSS name already (`--gap`, `-webkit-line-clamp`)
 * - `special` — one-off logic (fullScreen, backgroundImage url wrapping of bare paths, animation combo, etc.)
 *
 * IMPORTANT: special cases MUST return `css` tagged-template results,
 * NOT plain strings. The caller (styles/index.ts) embeds these in another
 * `css` template, and the interpolation chain requires template results
 * for correct nesting of pseudo-selectors, media queries, and @layer
 * wrapping. A previous "optimization" returned plain strings which broke
 * responsive styles, hover states, and media-query generation.
 */
const processSpecial = (
  d: Extract<PropertyDescriptor, { kind: 'special' }>,
  t: InnerTheme,
  css: Css,
): string | ReturnType<typeof css> => {
  switch (d.id) {
    case 'fullScreen':
      if (!t.fullScreen) return ''
      return css`
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
      `

    case 'backgroundImage':
      /* v8 ignore next — defensive empty-prop guard */
      if (!t.backgroundImage) return ''
      return css`
        background-image: ${backgroundImageValue(t.backgroundImage)};
      `

    case 'animation': {
      const parts = [t.keyframe, t.animation].filter(Boolean).join(' ')
      /* v8 ignore next — defensive empty-parts ternary */
      return parts ? `animation: ${parts};` : ''
    }

    case 'hideEmpty':
      /* v8 ignore next — defensive empty-prop guard */
      if (!t.hideEmpty) return ''
      return css`
        &:empty {
          display: none;
        }
      `

    case 'clearFix':
      /* v8 ignore next — defensive empty-prop guard */
      if (!t.clearFix) return ''
      return css`
        &::after {
          clear: both;
          content: '';
          display: table;
        }
      `

    case 'extendCss':
      /* v8 ignore next — defensive `?? ''` fallback */
      return (t.extendCss as string | undefined) ?? ''

    default:
      return ''
  }
}

const processDescriptor = (
  d: PropertyDescriptor,
  t: InnerTheme,
  css: Css,
  calc: Calc,
  shorthand: ReturnType<Edge>,
  borderRadiusFn: ReturnType<BorderRadius>,
): string | ReturnType<typeof css> => {
  switch (d.kind) {
    case 'simple':
      return (d.webkit ? toCssDecl(`-webkit-${d.css}`, t[d.key]) : '') + toCssDecl(d.css, t[d.key])

    case 'convert':
      return toCssDecl(d.css, d.unit ? values([t[d.key]], undefined, d.unit) : calc(t[d.key]))

    case 'named':
      return namedDecls(t)

    case 'convert_fallback':
      return toCssDecl(d.css, calc(...d.keys.map((k) => t[k])))

    case 'edge':
      return (
        shorthand(d.property, {
          full: t[d.keys.full] as Value,
          x: t[d.keys.x] as Value,
          y: t[d.keys.y] as Value,
          top: t[d.keys.top] as Value,
          left: t[d.keys.left] as Value,
          bottom: t[d.keys.bottom] as Value,
          right: t[d.keys.right] as Value,
        }) ?? ''
      )

    case 'border_radius':
      return (
        borderRadiusFn({
          full: t[d.keys.full] as Value,
          top: t[d.keys.top] as Value,
          bottom: t[d.keys.bottom] as Value,
          left: t[d.keys.left] as Value,
          right: t[d.keys.right] as Value,
          topLeft: t[d.keys.topLeft] as Value,
          topRight: t[d.keys.topRight] as Value,
          bottomLeft: t[d.keys.bottomLeft] as Value,
          bottomRight: t[d.keys.bottomRight] as Value,
        }) ?? ''
      )

    case 'special':
      return processSpecial(d, t, css)
  }
}

export default processDescriptor
