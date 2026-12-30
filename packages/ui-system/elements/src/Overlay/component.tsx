/**
 * Overlay component that renders a trigger element and conditionally shows
 * content via a Portal. The trigger receives a ref and optional show/hide
 * callbacks; the content is positioned and managed by the useOverlay hook.
 * A context Provider wraps the content to support nested overlays (e.g.,
 * a dropdown inside another dropdown) via blocked-state propagation.
 */

import type { VNodeChild } from '@pyreon/core'
// `_rp` MUST be imported under an ALIAS: the real `@pyreon/vite-plugin`
// compiler injects its own `import { _rp } from '@pyreon/core'` into any
// file it transforms (this one, in every dev/build pipeline) — a bare
// `_rp` import collides with the injected one ("Identifier `_rp` has
// already been declared", which broke the ui-showcase dev boot). Same
// class as the compiler's `cx` → `_cx` aliasing rule (anti-patterns
// "alias injected PUBLIC-name imports"); caught by the ui-showcase e2e —
// vitest's esbuild transform never injects, so unit tests can't see it.
import {
  _rp as _reactiveProp,
  createUniqueId,
  isClient,
  nativeCompat,
  Portal,
  splitProps,
} from '@pyreon/core'
import { _slotInLayer } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { renderChild, renderPlain, withAttributes } from '@pyreon/ui-core/internal'
import { PKG_NAME } from '../constants'
import type { Content, PyreonComponent } from '../types'
import { hasGetterProps } from '../utils'
import useOverlay, { type UseOverlayProps } from './useOverlay'

type Align = 'bottom' | 'top' | 'left' | 'right'
type AlignX = 'left' | 'center' | 'right'
type AlignY = 'bottom' | 'top' | 'center'

// The ref the renderer MUST attach to its root node — the hook needs it to
// measure/position, wire click-outside, and restore focus. Its key is `ref` by
// default (override via `triggerRefName` / `contentRefName`). Typed here so the
// idiomatic `trigger={(t) => <button ref={t.ref}>…}` typechecks (previously the
// renderer prop types omitted `ref`, forcing consumers to `any`-cast it).
type OverlayRef = (node: HTMLElement | null) => void

/** What `trigger` gets. `active` and `aria-expanded` change while it is on the page: read them in a function. */
export type TriggerProps = Partial<{
  ref: OverlayRef
  active: boolean
  showContent: () => void
  hideContent: () => void
  'aria-expanded': boolean
  'aria-haspopup': 'dialog' | 'menu'
  'aria-describedby': string
}>

/** What the layer gets. `active` and the `align` props change while it is on the page: read them in a function. */
export type ContentProps = Partial<{
  ref: OverlayRef
  active: boolean
  showContent: () => void
  hideContent: () => void
  align: Align
  alignX: AlignX
  alignY: AlignY
  role: 'dialog' | 'tooltip'
  id: string
  'aria-modal': 'true'
}>

type TriggerRenderer = (props: TriggerProps) => VNodeChild

type ContentRenderer = (props: ContentProps) => VNodeChild

// `Content` (the `render()` input) is a union carrying SEVERAL function types —
// `ComponentFn`, the generic `RenderProps<T>` and `VNodeChild`'s `() => …`
// accessor. With more than one function signature in the union, TypeScript
// gives an inline arrow NO contextual type, so the idiomatic
// `trigger={(t) => <button ref={t.ref} />}` failed strict mode with
// `TS7006: Parameter 't' implicitly has an 'any' type`. Every function reaching
// `render()` is invoked the same way (`h(fn, attachProps)`), so the renderer
// signature is the ONLY callable member the union needs: a component or a
// zero-arg accessor still assigns to it structurally.
type NonCallableContent = Exclude<Content, (...args: never[]) => unknown>

export type Props = {
  children: ContentRenderer | NonCallableContent
  trigger: TriggerRenderer | NonCallableContent
  DOMLocation?: HTMLElement
  triggerRefName?: string
  contentRefName?: string
} & UseOverlayProps

/**
 * What stands in `trigger` or in the content. This component is set up once, and a React or Preact app gives it new
 * elements with every render: there the layer shows them, so what is in them stays, with its state.
 */
const inSlot = (read: () => unknown, put: (content: unknown) => VNodeChild): VNodeChild => _slotInLayer(read, put) ?? put(read())

/** What the trigger and the content say to a screen reader about each other. */
const useRoles = (
  overlayProps: Partial<UseOverlayProps>,
  active: () => boolean,
  contentRef: (node: HTMLElement | null) => void,
) => {
  const readType = () => overlayProps.type

  const ariaHasPopup = () => {
    // Mirror useOverlay's documented default (`props.type ?? 'dropdown'`) so
    // an Overlay with no explicit `type` advertises the dropdown semantics it
    // actually gets.
    switch (readType() ?? 'dropdown') {
      case 'modal':
        return 'dialog' as const
      case 'tooltip':
        // A tooltip is a DESCRIPTION, not an interactive popup — the trigger
        // associates with it via aria-describedby (below), NOT aria-haspopup
        // (which is for menu/listbox/tree/grid/dialog popups). Omit it per the
        // WAI-ARIA Tooltip pattern; emitting both would be contradictory.
        return undefined
      case 'popover':
        // A popover is a NON-MODAL DIALOG popup (APG disclosure/popover
        // convention, same mapping Radix uses) — claiming 'menu' here told AT
        // to expect menuitem semantics that never exist.
        return 'dialog' as const
      case 'dropdown':
        return 'menu' as const
      default:
        // 'custom' — the hook can't know the popup's semantics; claiming any
        // value would be a guess. The consumer sets aria-haspopup themselves.
        return undefined
    }
  }

  // WAI-ARIA Tooltip pattern: the tooltip container has role="tooltip" and the
  // trigger references it via aria-describedby, so a screen reader reads the
  // tip when the trigger is focused. One stable id shared by both (SSR-safe).
  const tooltipId = signal(createUniqueId())

  // A `type` that can change changes what the trigger says about its popup.
  const byType = hasGetterProps(overlayProps, ['type'])
    ? <T,>(read: () => T) => _reactiveProp(read) as unknown as T
    : <T,>(read: () => T) => read()

  // An `id` of the content's own stays, and the trigger then names that one.
  const describedBy = () => (readType() === 'tooltip' ? tooltipId() : undefined)
  const contentIsHere = (el: HTMLElement | null) => {
    contentRef(el)
    if (el?.id) tooltipId.set(el.id)
  }

  const triggerAttributes = {
    'aria-expanded': _reactiveProp(() => active()),
    'aria-haspopup': byType(ariaHasPopup),
    'aria-describedby': readType() === 'tooltip' ? _reactiveProp(describedBy) : byType(describedBy),
  }

  const contentAttributes = () => ({
    // Structural (drive the DOM shape) so they may re-run the accessor if a
    // getter-shaped `type` flips — acceptable, that is a genuine structure
    // change (dialog↔tooltip↔menu).
    role: readType() === 'modal' ? 'dialog' : readType() === 'tooltip' ? 'tooltip' : undefined,
    id: readType() === 'tooltip' ? tooltipId.peek() : undefined,
    // ARIA STATE attr — the literal STRING, never a boolean (a boolean `true`
    // renders presence-only `aria-modal=""`, which assistive tech does NOT read
    // as "true"; see anti-patterns "Boolean ARIA-STATE attributes"). The runtime
    // now special-cases boolean aria, but passing the string is the defensive
    // contract and matches SSR serialization.
    'aria-modal': readType() === 'modal' ? 'true' : undefined,
  })

  return { triggerAttributes, contentAttributes, contentIsHere }
}

const Component: PyreonComponent<Props> = (props) => {
  const [own, overlayProps] = splitProps(props, [
    'children',
    'trigger',
    'DOMLocation',
    'triggerRefName',
    'contentRefName',
  ])

  const triggerRefName = own.triggerRefName ?? 'ref'
  const contentRefName = own.contentRefName ?? 'ref'

  const {
    active,
    triggerRef,
    contentRef,
    showContent,
    hideContent,
    align,
    alignX,
    alignY,
    // The hook attaches its listeners by itself.
    setupListeners: _setupListeners,
    Provider,
    ...ctx
  } = useOverlay(overlayProps)

  // LAZY config reads — `overlayProps` is a splitProps rest, so a compiler
  // getter-shaped prop (`type={sig()}` → `_rp()` → getter) survives onto it;
  // a destructure (`const { type } = overlayProps`) would fire the getter
  // once and freeze it. The CONTENT render calls these per open/close cycle
  // (its accessor re-runs), so they stay live there. The TRIGGER render runs
  // once at mount: it gets live ARIA props, but whether it gets showContent /
  // hideContent is decided there. They cannot always be passed: a trigger that
  // spreads its props on an element would have them called as accessors.
  const passHandlers = () =>
    overlayProps.openOn === 'manual' ||
    overlayProps.closeOn === 'manual' ||
    overlayProps.closeOn === 'clickOutsideContent'

  const { triggerAttributes, contentAttributes, contentIsHere } = useRoles(overlayProps, active, contentRef)
  const triggerProps = {
    [triggerRefName]: triggerRef,
    active: _reactiveProp(() => active()),
    ...triggerAttributes,
    ...(passHandlers() ? { showContent, hideContent } : {}),
  }

  const getContent = () => {
    // Inside the accessor this re-reads `overlayProps` per open/close cycle:
    // live for getter-shaped config props.
    const attributes = contentAttributes()

    return inSlot(() => own.children, (content) => renderChild(content, {
      attach: withAttributes,
      component: {
        [contentRefName]: contentIsHere,
        ...attributes,
        // `active` / `align` / `alignX` / `alignY` are `_rp()`-branded
        // accessors — the EXACT shape the compiler emits for
        // `prop={signal()}` and the same shape the trigger's
        // `aria-expanded` uses above. `makeReactiveProps` (mount
        // pipeline) converts them to live getters, so a content
        // renderer forwarding them (directly or through
        // Element/rocketstyle, both descriptor-preserving) gets a
        // reactive binding.
        //
        // Load-bearing WHY the accessor form (not a plain
        // `alignX()` value read): reading these signals INSIDE this
        // mount accessor subscribes it to them, so a viewport-edge
        // FLIP (`innerAlignY` 'bottom'→'top', written by the position
        // pass) re-ran the accessor → the whole Portal/content
        // subtree REMOUNTED. That double-fired the content's onMount
        // and dropped any internal state (an input the user was
        // typing in a popover). Passing them as `_rp()` thunks keeps
        // the align values LIVE for the content without the mount
        // accessor ever reading them — so a flip re-styles in place,
        // no remount. `active` stays gated by the outer `active()`
        // read (the mount/unmount decision), so its accessor form is
        // for consumer parity, not a remount fix.
        active: _reactiveProp(() => active()),
        align: _reactiveProp(() => align()),
        alignX: _reactiveProp(() => alignX()),
        alignY: _reactiveProp(() => alignY()),
        ...(passHandlers() ? { showContent, hideContent } : {}),
      },
      element: { ref: contentIsHere, ...attributes },
    }))
  }

  return (
    <>
      {
        // The trigger is rendered ONCE (stable element identity — a per-flip
        // re-render would REMOUNT the trigger subtree, destroying the element
        // the focus-restore in useOverlay.hideContent returns focus to, and
        // dropping focus mid-interaction). Reactivity rides on the PROPS
        // instead: `active` / `aria-expanded` are passed as `_rp()`-branded
        // accessors — the exact shape the compiler emits for
        // `active={signal()}` — which `makeReactiveProps` converts to live
        // getters in the mount pipeline. A trigger forwarding them to a DOM
        // element (directly or through Element/rocketstyle, which are
        // descriptor-preserving) gets a reactive binding: `aria-expanded`
        // flips "false" → "true" on open with NO trigger remount. Pre-fix,
        // `active: active()` read the signal at setup and froze both forever
        // (screen readers were told the popup never opens).
        //
        // An element takes the ref and the attributes; the other props are for
        // a component or a function.
        inSlot(
          () => own.trigger,
          (trigger) =>
            typeof trigger === 'function'
              ? renderPlain(trigger, triggerProps)
              : renderChild(trigger, {
                  attach: withAttributes,
                  component: triggerProps,
                  element: { ref: triggerRef, ...triggerAttributes },
                }),
        )
      }

      {() =>
        isClient && active() ? (
          <Portal target={own.DOMLocation ?? document.body}>
            <Provider {...ctx}>
              {getContent()}
            </Provider>
          </Portal>
        ) : null
      }
    </>
  )
}

const name = `${PKG_NAME}/Overlay` as const

// Mark as native — compat-mode jsx() runtimes skip wrapCompatComponent so
// Overlay's onMount + Portal + useOverlay hook setup run inside Pyreon's
// setup frame.

// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
// The branding rides the SAME PURE expression (a separate top-level
// `Component.x = y` assignment is an unremovable side effect that pinned every
// component in this package into every consumer bundle — importing just
// <Portal> paid the whole 7.5KB gz of @pyreon/elements). Object.assign returns
// the SAME fn, so nativeCompat marks and returns that identical object.
export default /* @__PURE__ */ nativeCompat(
  /* @__PURE__ */ Object.assign(Component, {
    displayName: name,
    pkgName: PKG_NAME,
    PYREON__COMPONENT: name,
  }),
)