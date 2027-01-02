import { h, type NativeItem, nativeCompat, onMount, Portal as CorePortal, type VNodeChild } from '@pyreon/core'
import { NATIVE_MARK } from '@pyreon/core/internal'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { childrenOf, ofLayer } from './owner'

type Host<Shadow, Svg> = (Svg extends true ? SVGGElement : HTMLDivElement) &
  (Shadow extends true ? { readonly shadowRoot: ShadowRoot } : object)

export interface PortalProps<Shadow extends boolean = false, Svg extends boolean = false> {
  /** Where the content goes, `document.body` without it. */
  mount?: Node | undefined
  /** Puts the content into a shadow root, so the styles of the page do not reach it. */
  useShadow?: Shadow
  /** The host is a `<g>`, for content inside an `<svg>`. */
  isSVG?: Svg
  /** Gets the host once the content is in it. */
  ref?: ((host: Host<Shadow, Svg>) => void) | undefined
  children?: VNodeChild
}

/** What the host reads of a Portal's props, whatever the kind of host. */
interface HostProps {
  useShadow?: boolean
  isSVG?: boolean
  ref?: ((host: never) => void) | undefined
  children?: VNodeChild
}

/**
 * The host with the content in it. It is itself the content of a portal in
 * `mount`, so it goes with that one, and a page that hydrates around `mount`
 * leaves it where it is.
 */
const PortalHost = /* @__PURE__ */ nativeCompat(function PortalHost({ of }: { of: HostProps }): VNodeChild {
  const el = of.isSVG
    ? document.createElementNS('http://www.w3.org/2000/svg', 'g')
    : document.createElement('div')
  const host: NativeItem = { $$pyreon: NATIVE_MARK, el: el as HTMLElement, cleanup: null }
  // In braces: `onMount` takes what `ref` returns for a cleanup.
  onMount(() => {
    of.ref?.(el as never)
  })

  return [
    host as unknown as VNodeChild,
    CorePortal({
      target: of.useShadow && !of.isSVG ? el.attachShadow({ mode: 'open' }) : el,
      children: childrenOf(of),
    }),
  ]
})

/**
 * Solid's `<Portal>`: shows its content somewhere else on the page, in a host
 * of its own: a `<div>`, or a `<g>` with `isSVG`. The host goes with the
 * portal. In `<head>` there is no host. A server renders nothing for it.
 */
export const Portal = /* @__PURE__ */ ofLayer(function Portal<Shadow extends boolean = false, Svg extends boolean = false>(
  props: PortalProps<Shadow, Svg>,
): VNodeChild {
  if (_requestOwner()) return null
  // The renderer needs a node it can put children into, the type of core's `<Portal>` is an element.
  const mount = (props.mount ?? document.body) as Element

  return CorePortal({
    target: mount,
    children: mount instanceof HTMLHeadElement ? childrenOf(props) : h(PortalHost, { of: props }),
  })
})
