/**
 * @pyreon/preact-compat
 *
 * Preact-compatible API shim that runs on Pyreon's reactive engine.
 *
 * Provides the core Preact API surface: h, Fragment, render, hydrate,
 * Component class, PureComponent, createContext, createRef, cloneElement,
 * toChildArray, isValidElement, createPortal, lazy, Suspense, ErrorBoundary,
 * and the options hook object.
 *
 * For hooks, import from "@pyreon/preact-compat/hooks".
 * For signals, import from "@pyreon/preact-compat/signals".
 */

import type { ComponentFn, LazyComponent, VNodeChild } from '@pyreon/core'
import {
  createRef,
  ErrorBoundary,
  Fragment,
  lazy as coreLazy,
  nativeCompat,
  Portal,
  Suspense as CoreSuspense,
} from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { hydrateRoot, mount, trackVisitorChanges } from '@pyreon/runtime-dom'
import {
  cloneElement as sharedCloneElement,
  type ComponentClass,
  type ComponentType,
  endRootOf,
  type FunctionComponent,
  hydrateInto,
  type PropsWithChildren,
  type ReactElement,
  type RefAttributes,
  renderInto,
  rootOf,
  type SuspenseProps,
} from '@pyreon/runtime-dom/compat'
import { toCompatComponent } from './jsx-runtime'

// ─── Core JSX ────────────────────────────────────────────────────────────────

/** Preact's hyperscript function — maps directly to Pyreon's h() */
// `h` / `createElement` route through the compat JSX runtime so a component
// gets the hook wrapper (core's `h` skipped it: hooks threw outside render).
export { createElement as h, createElement } from './jsx-runtime'

export { Fragment }

// ─── Render / Hydrate ────────────────────────────────────────────────────────

/**
 * Preact's `render(vnode, container)`: done when it returns. Rendering into the
 * same container again updates the tree, and `null` removes it.
 */
export function render(vnode: VNodeChild, container: Element): void {
  if (vnode == null) endRootOf(container)
  else renderInto(container, vnode, () => rootOf((view) => mount(view, container)))
}

/** Preact's `hydrate(vnode, container)`: takes over the page the server sent. */
export function hydrate(vnode: VNodeChild, container: Element): void {
  // The compiler, which writes this call elsewhere, does not see an app in Preact mode.
  trackVisitorChanges()
  hydrateInto(container, vnode, () =>
    rootOf((view) => hydrateRoot(container, view), { view: vnode }),
  )
}

// ─── Context, classes ────────────────────────────────────────────────────────

/** The props of a component as its body gets them, with the children and the ref. */
// oxlint-disable-next-line typescript/no-explicit-any -- as in Preact: the component says which element its ref holds
export type RenderableProps<P, Target = any> = Readonly<PropsWithChildren<P> & RefAttributes<Target>>
/** A function or a class. */
export type AnyComponent<P = object, S = object> = ComponentClass<P, S> | FunctionComponent<P>
export type { AriaRole, CSSProperties } from '@pyreon/core'
export type { JSX } from './jsx-runtime'
export type { Signalish, SignalLike } from './preact-jsx'
/** What `createContext` returns. */
export type { CompatContext as Context, CompatContext as PreactContext } from '@pyreon/runtime-dom/compat'
export type {
  Attributes,
  ClassAttributes,
  ComponentClass,
  ComponentClass as ComponentConstructor,
  ComponentType,
  ComponentType as ComponentFactory,
  Consumer,
  Consumer as PreactConsumer,
  ContextType,
  ErrorInfo,
  EventHandler,
  FunctionComponent,
  FunctionComponent as FunctionalComponent,
  Key,
  Provider,
  Provider as PreactProvider,
  ReactElement as VNode,
  ReactNode as ComponentChild,
  ReactNode as ComponentChildren,
  Ref,
  RefCallback,
  RefObject,
} from '@pyreon/runtime-dom/compat'
export type {
  AnchorHTMLAttributes,
  AreaHTMLAttributes,
  AriaAttributes,
  AudioHTMLAttributes,
  BaseHTMLAttributes,
  BlockquoteHTMLAttributes,
  ButtonHTMLAttributes,
  CanvasHTMLAttributes,
  ColgroupHTMLAttributes,
  ColHTMLAttributes,
  ComponentProps,
  DataHTMLAttributes,
  DelHTMLAttributes,
  DetailedHTMLProps,
  DetailsHTMLAttributes,
  DialogHTMLAttributes,
  DOMAttributes,
  EmbedHTMLAttributes,
  FieldsetHTMLAttributes,
  FormHTMLAttributes,
  HTMLAttributeAnchorTarget,
  HTMLAttributeCrossOrigin,
  HTMLAttributeReferrerPolicy,
  HTMLAttributes,
  HtmlHTMLAttributes,
  HTMLInputTypeAttribute,
  IframeHTMLAttributes,
  ImgHTMLAttributes,
  InputHTMLAttributes,
  InsHTMLAttributes,
  LabelHTMLAttributes,
  LiHTMLAttributes,
  LinkHTMLAttributes,
  MapHTMLAttributes,
  MediaHTMLAttributes,
  MenuHTMLAttributes,
  MetaHTMLAttributes,
  MeterHTMLAttributes,
  ObjectHTMLAttributes,
  OlHTMLAttributes,
  OptgroupHTMLAttributes,
  OptionHTMLAttributes,
  OutputHTMLAttributes,
  ParamHTMLAttributes,
  ProgressHTMLAttributes,
  QuoteHTMLAttributes,
  ScriptHTMLAttributes,
  SelectHTMLAttributes,
  SlotHTMLAttributes,
  SourceHTMLAttributes,
  StyleHTMLAttributes,
  SVGAttributes,
  TableHTMLAttributes,
  TdHTMLAttributes,
  TextareaHTMLAttributes,
  ThHTMLAttributes,
  TimeHTMLAttributes,
  TrackHTMLAttributes,
  VideoHTMLAttributes,
} from './element-props'
export type {
  AnimationEventHandler,
  ClipboardEventHandler,
  CompositionEventHandler,
  DragEventHandler,
  FocusEventHandler,
  GenericEventHandler,
  InputEventHandler,
  KeyboardEventHandler,
  MouseEventHandler,
  PointerEventHandler,
  SubmitEventHandler,
  TargetedAnimationEvent,
  TargetedClipboardEvent,
  TargetedCompositionEvent,
  TargetedDragEvent,
  TargetedEvent,
  TargetedFocusEvent,
  TargetedInputEvent,
  TargetedKeyboardEvent,
  TargetedMouseEvent,
  TargetedPointerEvent,
  TargetedSubmitEvent,
  TargetedToggleEvent,
  TargetedTouchEvent,
  TargetedTransitionEvent,
  TargetedUIEvent,
  TargetedWheelEvent,
  ToggleEventHandler,
  TouchEventHandler,
  TransitionEventHandler,
  UIEventHandler,
  WheelEventHandler,
} from './events'

// The same code as in `@pyreon/react-compat`.
export { Component, createContext, PureComponent, useContext } from '@pyreon/runtime-dom/compat'

/** The element with more props. As in Preact they may have any name: a `child: VNode` does not say which ones it takes. */
export const cloneElement = sharedCloneElement as <P>(
  element: ReactElement<P>,
  props?: object | null,
  ...children: VNodeChild[]
) => ReactElement<P>

// ─── Refs ────────────────────────────────────────────────────────────────────

export { createRef }

// ─── toChildArray ────────────────────────────────────────────────────────────

/**
 * Flatten children into a flat array, filtering out null/undefined/boolean.
 * Matches Preact's `toChildArray` utility.
 */
type NestedChildren = VNodeChild | NestedChildren[]

export function toChildArray(children: NestedChildren): VNodeChild[] {
  const result: VNodeChild[] = []
  flatten(children, result)
  return result
}

function flatten(value: NestedChildren, out: VNodeChild[]): void {
  if (value == null || typeof value === 'boolean') return
  // Unwrap the Pyreon compiler's `() => x` accessor wrap. When a parent
  // emits `<MyComp>{data.map(fn)}</MyComp>` (any non-stable expression
  // as children — CallExpression, ConditionalExpression, etc.), the
  // compiler's prop-inlining pass rewrites it as
  // `MyComp({ children: () => data.map(fn) })`. Iterating the function
  // as a child would silently treat the function as ONE child and the
  // downstream `toChildArray` call would lose every real child after
  // position 0. Mirrors the kinetic Iterator + elements Iterator fix
  // from PRs #731 / #736.
  if (typeof value === 'function') {
    flatten((value as () => NestedChildren)(), out)
    return
  }
  // The children of a component that one of Pyreon's shows are one live position.
  if (_isVNode(value) && '_mount' in value) flatten(value.children, out)
  else if (Array.isArray(value)) {
    for (const child of value) {
      flatten(child, out)
    }
  } else {
    out.push(value as VNodeChild)
  }
}

// ─── isValidElement ──────────────────────────────────────────────────────────

/**
 * Check if a value is a VNode (like Preact's isValidElement).
 */
export function isValidElement<P>(x: unknown): x is ReactElement<P> {
  return _isVNode(x)
}

// ─── createPortal ───────────────────────────────────────────────────────────

/**
 * Preact-compatible `createPortal(children, target)`.
 */
export function createPortal(children: VNodeChild, target: Element): VNodeChild {
  return Portal({ target, children })
}

// ─── Suspense / lazy / ErrorBoundary ─────────────────────────────────────────

/**
 * Preact-compatible `lazy()` — `@pyreon/core`'s `lazy()`, with two compat fixes:
 *
 * 1. The loaded component is mounted the way `jsx()` would mount it (wrapped
 *    in a render frame unless marked `nativeCompat`). Core's `lazy()` mounts
 *    the raw component, so a Preact-style component using hooks threw
 *    "Hook called outside of a component render".
 * 2. The lazy itself is marked `nativeCompat`, so `jsx()` does not wrap it. A
 *    wrapped lazy hides the `__loading` / `__load` protocol behind the wrapper:
 *    `<Suspense>` never showed its fallback, and the SSR renderers could not
 *    see a still-loading chunk to wait for, rendering nothing.
 *
 * @example
 * const Page = lazy(() => import('./Page'))
 * <Suspense fallback={<Spinner />}><Page /></Suspense>
 */
export function lazy<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
): LazyComponent<P> {
  return nativeCompat(
    coreLazy<P>(() =>
      load().then((m) => ({ default: toCompatComponent(m.default as ComponentFn<P>) })),
    ),
  )
}

/** `<Suspense>`. As in Preact the `fallback` may be left out: nothing is shown while it waits then. */
export const Suspense = CoreSuspense as FunctionComponent<SuspenseProps>

export { ErrorBoundary }

// ─── options ─────────────────────────────────────────────────────────────────

/**
 * Preact's plugin/hook system. Exposed as an empty object for compatibility
 * with libraries that check for `options._hook`, `options.vnode`, etc.
 */
export const options: Record<string, unknown> = {}

// ─── version ────────────────────────────────────────────────────────────────

export const version = '10.0.0-pyreon'
