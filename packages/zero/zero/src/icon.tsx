import type { SvgAttributes, VNodeChild } from '@pyreon/core'
import { h, mergeProps, splitProps } from '@pyreon/core'
import { _appComponent } from '@pyreon/core/internal'
import { isLive, madeFrom } from './utils/is-live'

// ─── Icon ───────────────────────────────────────────────────────────────────
//
// Renders a FULL, already-complete SVG that you loaded — it does NOT
// synthesize its own <svg> wrapper around hand-authored <path> children.
// You load an svg (it contains the <svg> root itself); Icon renders it and
// makes it container-sizable + theme-aware.
//
// Two ways to hand it the loaded svg (you chose: support both):
//   • `as`  — an imported SVG *component* (`import X from './x.svg?component'`).
//             Rendered directly — NO host wrapper. Recommended form: it's a
//             real <svg> element, so container-fill is reliable.
//   • `svg` — the raw `<svg>…</svg>` *markup string*
//             (`import x from './x.svg?raw'`). Inlined via a single `<span>`
//             host (a markup string can't mount without a parent element —
//             this one host is unavoidable for the string form).
//
// Either way:
//   • Container-filling defaults (`fill="currentColor"`,
//     `display:block;width:100%;height:100%`) — every consumer prop spreads
//     through and OVERRIDES them (`style`, `class`, `fill`, `aria-*`, …).
//   • No fixed size → it fills its container; the consumer's wrapper
//     (`<span style="width:2rem"><Icon/></span>`, a flex/grid cell,
//     `font-size`) controls the size.
//   • `fill="currentColor"` → CSS `color` themes it (dark mode for free).
//
// Two layers (mirrors createImage/Image):
//   1. createIcon(source) — factory: one component per loaded glyph
//   2. Icon               — generic shell for a one-off loaded svg
//
// Props are handed on with `h` and `mergeProps`, not with a JSX spread: this
// file is published without Pyreon's compiler, and there a spread reads every
// prop once. The icon would keep its first `class`, `name` or `svg`.
//
// There is intentionally no `useIcon` — an icon has no composable behaviour
// (no async, no state, no router). A hook layer would be surface for its
// own sake.

const FILL_STYLE = 'display:block;width:100%;height:100%'

/** An imported SVG component (`import X from './x.svg?component'`). */
export type SvgComponent = (props: SvgAttributes) => VNodeChild

/**
 * Props for {@link Icon}. The standard `<svg>` attribute surface
 * (`fill`, `class`, `style`, `aria-*`, `onClick`, …) — every one passed
 * straight through and overriding the container-fill defaults — plus the
 * two source props.
 */
export interface IconProps extends Omit<SvgAttributes, 'fill'> {
  /** Default `currentColor`. `null` leaves it out, as `style={null}` leaves the default style out. */
  fill?: SvgAttributes['fill'] | null
  /**
   * An imported SVG component, e.g. `import X from './icon.svg?component'`.
   * Rendered directly with no host wrapper. Recommended over `svg`.
   */
  as?: SvgComponent | undefined
  /**
   * A full `<svg>…</svg>` markup string, e.g.
   * `import x from './icon.svg?raw'`. Inlined inside a single `<span>` host.
   *
   * **This markup is rendered RAW — it is never sanitized.** Pyreon's
   * `dangerouslySetInnerHTML` assigns verbatim by design, so an `<svg>` string
   * containing `<script>` or an `onload=` attribute executes in your page's
   * origin. The sanitized `innerHTML` prop is not an option here: it needs a
   * `DOMParser` and therefore cannot run during SSR, and an icon has to render
   * on the server.
   *
   * So the contract is: **`svg` takes markup YOU control.** A build-time
   * `?raw` import of a file in your repo is exactly right. A string that came
   * from an API response, a CMS, a database or a URL is an XSS hole — pass
   * that through a sanitizer first, or render it client-side where the
   * sanitized `innerHTML` prop applies.
   *
   * `pyreon/no-unsanitized-inner-html` flags the misuse in consumer code.
   * Prefer {@link IconProps.as} where you can: an imported SVG *component* is
   * compiled markup and carries none of this.
   */
  svg?: string | undefined
}

/**
 * Render a loaded SVG — container-filling, theme-aware, props-transparent.
 *
 * @example
 * import Check from './check.svg?component'
 * <span style="width:2rem"><Icon as={Check} /></span>
 *
 * @example
 * import check from './check.svg?raw'
 * <span style="width:2rem"><Icon svg={check} /></span>
 */
export function Icon(props: IconProps): VNodeChild {
  const [own, rest] = splitProps(props, ['as', 'svg'])

  const icon = () => {
    // Component form — render the imported SVG directly, no host wrapper.
    // Defaults first, so the consumer's props override them.
    if (own.as) return h(_appComponent(own.as), mergeProps({ fill: 'currentColor', style: FILL_STYLE }, rest))

    // Raw-markup form — the string already contains its own <svg>, so we
    // inline it via a single <span> host. The markup comes last, so a prop
    // cannot replace it. svg-only props (`fill`, `viewBox`, …) do not apply to
    // the host and cannot reach the markup.
    if (own.svg) {
      const host = mergeProps({ style: FILL_STYLE }, rest)
      const markup = { dangerouslySetInnerHTML: { __html: own.svg } }
      const beside = isLive(rest, 'children') ? () => rest.children : rest.children

      // An element holds markup or children: the server writes one of them only. With children, the markup has its own element.
      return beside === undefined ? h('span', mergeProps(host, markup)) : h('span', host, h('span', { ...markup, style: 'display:contents' }), beside)
    }

    return null
  }

  // Another glyph is another element. Every other prop changes the one that is there.
  return isLive(own, 'as') || isLive(own, 'svg') ? icon : icon()
}

/**
 * Build a reusable icon component from a loaded svg — a markup string OR an
 * imported SVG component. The result is still just `<Icon>`, so it's
 * container-sizable + theme-aware with every prop passed through.
 *
 * @example
 * import check from './check.svg?raw'
 * export const Check = createIcon(check)
 *
 * import StarSvg from './star.svg?component'
 * export const Star = createIcon(StarSvg)
 *
 * // …sized + themed entirely by the consumer:
 * <span style="width:48px"><Check class="text-green-600" /></span>
 */
export function createIcon(
  source: string | SvgComponent,
): (props: Omit<IconProps, 'as' | 'svg'>) => VNodeChild {
  const loaded = typeof source === 'string' ? { svg: source } : { as: source }

  return (props: Omit<IconProps, 'as' | 'svg'>) => h(Icon, mergeProps(loaded, props))
}

// ─── createNamedIcon — typed icon-set runtime ────────────────────────────────
//
// The runtime half of `iconsPlugin`. The plugin scans a folder and writes a
// generated file that calls this with a registry literal; `keyof typeof
// REGISTRY` makes `name` a strict union (autocompletes, rejects typos) and
// gives real go-to-definition — zero per-app wiring.

/** How a named icon set renders each entry. */
export type IconMode = 'inline' | 'image'

/** Props of a component built by {@link createNamedIcon}. */
export type NamedIconProps<R extends Record<string, string>> = {
  /** A name from the scanned set — strictly typed to the available files. */
  name: keyof R & string
  /** `<img>` alt text (image mode). Defaults to `""` (decorative). */
  alt?: string
} & Omit<IconProps, 'as' | 'svg'>

/**
 * Build a strictly-typed `<Icon name="…" />` from a name→source registry.
 *
 * - `mode: 'inline'` (default) — `source` is raw `<svg>` markup; rendered via
 *   {@link Icon} so it's `currentColor`-themeable (system icons you recolor).
 * - `mode: 'image'` — `source` is an asset URL; rendered as `<img>` with NO
 *   svg mutation, original colors preserved (colorful / brand icons).
 *
 * Either way it stays container-filling + props-transparent. Not called by
 * hand normally — `iconsPlugin` emits the generated file that calls it.
 *
 * @example
 * // icons.gen.tsx (auto-generated):
 * export const Icon = createNamedIcon({ 'check-circle': '<svg…' })
 * // app:
 * <span style="width:2rem"><Icon name="check-circle" /></span>
 */
export function createNamedIcon<R extends Record<string, string>>(
  registry: R,
  options: { mode?: IconMode } = {},
): (props: NamedIconProps<R>) => VNodeChild {
  const mode = options.mode ?? 'inline'

  return (props: NamedIconProps<R>) => {
    const source = (as: string) => madeFrom(props, 'name', as, () => registry[props.name])

    // svg-only props can't apply to an <img>; only host attrs forward.
    if (mode === 'image') return h('img', mergeProps(source('src'), { alt: '', style: FILL_STYLE }, splitProps(props, ['name'])[1]))

    // `alt` is the text of an <img>: it is no attribute of an inline <svg>.
    return h(Icon, mergeProps(source('svg'), splitProps(props, ['name', 'alt'])[1]))
  }
}
