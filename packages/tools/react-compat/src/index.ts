/**
 * @pyreon/react-compat
 *
 * Fully React-compatible hook API powered by Pyreon's reactive engine.
 *
 * Components re-render on state change — just like React. Hooks return plain
 * values and use deps arrays for memoization. Existing React code works
 * unchanged when paired with `pyreon({ compat: "react" })` in your vite config.
 *
 * USAGE:
 *   import { useState, useEffect } from "react"          // aliased by vite plugin
 *   import { createRoot } from "react-dom/client"         // aliased by vite plugin
 */

import type { ComponentFn, LazyComponent, VNodeChild } from '@pyreon/core'
import {
  ErrorBoundary,
  lazy as coreLazy,
  nativeCompat,
  Portal,
  Suspense as CoreSuspense,
} from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { batch } from '@pyreon/reactivity'
import {
  type CompatContext,
  flushCompat,
  noteHook,
  type ComponentClass,
  type ComponentType,
  type FunctionComponent,
  getHookIndex,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefCallback,
  type RefObject,
  type SuspenseProps,
  useMemo,
  useRef,
  useState,
} from '@pyreon/runtime-dom/compat'
import type { HTMLAttributes, SVGAttributes } from './element-props'
import { jsx, toCompatComponent } from './jsx-runtime'

export type { Props, VNode, VNodeChild } from '@pyreon/core'
export { Fragment, createRef } from '@pyreon/core'
// `createElement` / `h` route through the compat JSX runtime so a component
// gets the hook wrapper (core's `h` skipped it: hooks threw outside render).
export { createElement, createElement as h } from './jsx-runtime'
// The same code as in `@pyreon/preact-compat`.
export {
  cloneElement,
  Component,
  createContext,
  flushSync,
  forwardRef,
  memo,
  PureComponent,
  startTransition,
  StrictMode,
  use,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from '@pyreon/runtime-dom/compat'

// ─── Transitions ─────────────────────────────────────────────────────────────

/** Also one of another library: React asks for `then`. */
const isPromise = <T>(value: T | PromiseLike<T>): value is PromiseLike<T> =>
  typeof (value as PromiseLike<T> | null | undefined)?.then === 'function'

/** Hook: a function that gives an error to the nearest error boundary, because the next render throws it. */
function useFail(): (error: unknown) => void {
  const [failed, setFailed] = useState<{ error: unknown } | null>(null)
  if (failed) throw failed.error

  return (error) => setFailed({ error })
}

/**
 * React-compatible `useTransition`: `[isPending, startTransition]`. Nothing is
 * put off, because Pyreon has no concurrent mode. `isPending` is `true` while
 * the promise of an async function is open.
 */
export function useTransition(): [isPending: boolean, startTransition: (fn: () => unknown) => void] {
  const fail = useFail()
  const [isPending, setIsPending] = useState(false)
  const start = useMemo(() => {
    let open = 0
    const end = (): void => {
      if (!--open) setIsPending(false)
    }

    return (fn: () => unknown): void => {
      try {
        const answer = fn()
        if (!isPromise(answer)) return
        open++
        setIsPending(true)
        answer.then(end, fail)
      } catch (error) {
        fail(error)
      }
    }
  }, [])

  return [isPending, start]
}

/**
 * React-compatible `useDeferredValue` — returns the value as-is.
 */
export function useDeferredValue<T>(value: T): T {
  noteHook()
  return value
}

// ─── Batching ────────────────────────────────────────────────────────────────

export { batch }

// ─── Portals ─────────────────────────────────────────────────────────────────

/**
 * React-compatible `createPortal(children, target)`.
 */
export function createPortal(children: VNodeChild, target: Element): ReactPortal {
  return Portal({ target, children })
}

/** What `createPortal` returns. */
export type ReactPortal = VNodeChild

// ─── Suspense / lazy / ErrorBoundary ─────────────────────────────────────────

/**
 * React-compatible `lazy()` — `@pyreon/core`'s `lazy()`, with two compat fixes:
 *
 * 1. The loaded component is mounted the way `jsx()` would mount it (wrapped
 *    in a render frame unless marked `nativeCompat`). Core's `lazy()` mounts
 *    the raw component, so a React-style component using hooks threw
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

/** `<Suspense>`. As in React the `fallback` may be left out: nothing is shown while it waits then. */
export const Suspense = CoreSuspense as FunctionComponent<SuspenseProps>
export { ErrorBoundary }

// ─── Children utilities ─────────────────────────────────────────────────────

function flattenChildren(children: VNodeChild | VNodeChild[]): VNodeChild[] {
  if (children == null) return []
  // Unwrap the Pyreon compiler's `() => x` accessor wrap. When a parent
  // emits `<MyComp>{data.map(fn)}</MyComp>` (any non-stable expression as
  // children — CallExpression, ConditionalExpression, etc.), the
  // compiler's prop-inlining pass rewrites it as
  // `MyComp({ children: () => data.map(fn) })`. Iterating the function
  // as a child would silently treat the function as ONE child and the
  // downstream `React.Children.map / forEach / count / toArray / only`
  // call would lose every real child after position 0. Mirrors the
  // kinetic Iterator + elements Iterator fix from PRs #731 / #736.
  if (typeof children === 'function') {
    children = (children as () => VNodeChild | VNodeChild[])()
    // Recurse — the unwrapped value may itself be null / a single child
    // / an array / nested arrays; one normalization pass is sufficient
    // because the compiler never double-wraps.
    return flattenChildren(children as VNodeChild | VNodeChild[])
  }
  // The children of a component that one of Pyreon's shows are one live position.
  if (_isVNode(children) && '_mount' in children) return flattenChildren(children.children)
  if (!Array.isArray(children)) return [children]
  const result: VNodeChild[] = []
  for (const child of children) {
    if (Array.isArray(child)) {
      result.push(...flattenChildren(child))
    } else {
      result.push(child)
    }
  }
  return result
}

/**
 * React-compatible `Children` utilities for working with VNode children.
 */
export const Children = {
  /**
   * Iterate over children, calling `fn` for each non-null child.
   */
  map<T>(children: VNodeChild | VNodeChild[], fn: (child: VNodeChild, index: number) => T): T[] {
    const flat = flattenChildren(children)
    const result: T[] = []
    let validIndex = 0
    for (let i = 0; i < flat.length; i++) {
      const child = flat[i]
      if (child == null || child === true || child === false) continue
      const mapped = fn(child, validIndex)
      // Assign key to mapped VNode children if they don't already have one
      if (_isVNode(mapped) && mapped.key == null) mapped.key = `.${validIndex}`
      result.push(mapped)
      validIndex++
    }
    return result
  },

  /**
   * Call `fn` for each non-null child (no return value).
   */
  forEach(children: VNodeChild | VNodeChild[], fn: (child: VNodeChild, index: number) => void): void {
    const flat = flattenChildren(children)
    let validIndex = 0
    for (let i = 0; i < flat.length; i++) {
      const child = flat[i]
      if (child == null || child === true || child === false) continue
      fn(child, validIndex++)
    }
  },

  /**
   * Count non-null children.
   */
  count(children: VNodeChild | VNodeChild[]): number {
    const flat = flattenChildren(children)
    let count = 0
    for (const child of flat) {
      if (child != null && child !== true && child !== false) count++
    }
    return count
  },

  /**
   * Convert children to a flat array.
   */
  toArray(children: VNodeChild | VNodeChild[]): VNodeChild[] {
    const flat = flattenChildren(children)
    return flat.filter((child) => child != null && child !== true && child !== false)
  },

  /**
   * Assert and return the only child. Throws if not exactly one child.
   */
  only(children: VNodeChild | VNodeChild[]): VNodeChild {
    const arr = Children.toArray(children)
    if (arr.length !== 1) {
      throw new Error('[Pyreon] Children.only expected exactly one child')
    }
    return arr[0] as VNodeChild
  },
}

// ─── useActionState ─────────────────────────────────────────────────────────

/**
 * React-compatible `useActionState`: `[state, dispatch, isPending]`. The calls
 * of `dispatch` run one after the other, each with the state that the one
 * before it returned, and the last one is shown. An action that fails drops the
 * calls behind it, and its error goes to the nearest error boundary.
 */
export function useActionState<S, P>(
  action: (state: S, payload: P) => S | PromiseLike<S>,
  initialState: S,
  _permalink?: string,
): [state: S, dispatch: (payload: P) => void, isPending: boolean] {
  const fail = useFail()
  // In an object: a function is a state like any other
  const [shown, show] = useState({ state: initialState })
  const [isPending, setIsPending] = useState(false)
  const latest = useRef(action)
  latest.current = action

  const dispatch = useMemo(() => {
    let state = initialState
    const calls: (() => S | PromiseLike<S>)[] = []

    const failed = (error: unknown): void => {
      calls.length = 0
      fail(error)
    }
    const done = (next: S): void => {
      state = next
      calls.shift()
      if (calls.length) return run()
      show({ state })
      setIsPending(false)
    }
    const run = (): void => {
      try {
        const answer = calls[0]!()
        if (isPromise(answer)) answer.then(done, failed)
        else done(answer)
      } catch (error) {
        failed(error)
      }
    }

    return (payload: P): void => {
      const { current } = latest
      if (calls.push(() => current(state, payload)) > 1) return
      setIsPending(true)
      run()
    }
  }, [])

  return [shown.state, dispatch, isPending]
}

// ─── useOptimistic ──────────────────────────────────────────────────────────

/**
 * React 19 `useOptimistic` — returns `[optimisticState, addOptimistic]`.
 *
 * `optimisticState` is `passthrough` reduced through every pending optimistic
 * action. Calling `addOptimistic(action)` layers an action on and re-renders.
 *
 * React discards optimistic updates once the surrounding async action settles
 * and the host re-renders with the real value. Pyreon has no concurrent
 * transitions, so the faithful equivalent is: the optimistic overlay is
 * cleared whenever `passthrough` changes (i.e. the real update landed). Until
 * then the layered actions stay applied — the observable behavior matches
 * React for the canonical "show optimistic → await action → real value" flow.
 *
 * @example
 * const [optimisticTodos, addOptimisticTodo] = useOptimistic(
 *   todos,
 *   (state, newTodo) => [...state, { ...newTodo, pending: true }],
 * )
 * // addOptimisticTodo({ text }) → renders the pending row immediately;
 * // when the server round-trip resolves and the parent passes fresh `todos`,
 * // the overlay resets to the real list.
 */
export function useOptimistic<S, A = S>(
  passthrough: S,
  reducer?: (state: S, action: A) => S,
): [S, (action: A) => void] {
  const ctx = noteHook()
  if (!ctx) {
    // Outside a component render there is no re-render channel — return the
    // base value and a no-op adder (matches React degrading gracefully).
    return [passthrough, () => {}]
  }
  const idx = getHookIndex()

  if (ctx.hooks.length <= idx) {
    const entry = {
      base: passthrough,
      actions: [] as A[],
      add: null as unknown as (action: A) => void,
    }
    // Stable adder identity across renders (React guarantee).
    entry.add = (action: A) => {
      entry.actions.push(action)
      ctx.scheduleRerender()
    }
    ctx.hooks.push(entry)
  }

  const entry = ctx.hooks[idx] as { base: S; actions: A[]; add: (action: A) => void }

  // Real update landed → discard the optimistic overlay.
  if (!Object.is(entry.base, passthrough)) {
    entry.base = passthrough
    entry.actions = []
  }

  const apply = reducer ?? ((_state: S, action: A) => action as unknown as S)
  const optimistic = entry.actions.reduce<S>(
    (acc, action) => apply(acc, action),
    passthrough,
  )
  return [optimistic, entry.add]
}

// ─── isValidElement ─────────────────────────────────────────────────────────

/**
 * React-compatible `isValidElement` — checks if a value is a VNode.
 */
export function isValidElement<P>(value: unknown): value is ReactElement<P> {
  return _isVNode(value)
}

// ─── useDebugValue ──────────────────────────────────────────────────────────

/**
 * React-compatible `useDebugValue` — no-op in Pyreon (no React DevTools integration).
 */
export function useDebugValue<T>(_value: T, _format?: (v: T) => unknown): void {}

// ─── act (testing) ──────────────────────────────────────────────────────────

/**
 * React-compatible `act` — runs the callback and everything it leads to:
 * renders, effects, and what the effects changed.
 */
export async function act(fn: () => void | Promise<void>): Promise<void> {
  await fn()
  for (let i = 0; i < 3; i++) {
    flushCompat()
    await new Promise<void>((r) => queueMicrotask(r))
  }
}

// ─── version ────────────────────────────────────────────────────────────────

export const version = '19.0.0-pyreon'

// ─── Profiler ──────────────────────────────────────────────────

/**
 * React-compatible `Profiler` — pass-through in Pyreon (no profiling integration).
 */
export function Profiler(props: {
  id: string
  onRender?: (...args: unknown[]) => void
  children?: VNodeChild
}): VNodeChild {
  return props.children ?? null
}

// ─── React 19.x additions: Activity / ViewTransition / cache ────────────────

/**
 * React-compatible `<Activity mode>`. `'hidden'` keeps the children mounted
 * but not displayed; `'visible'` (the default) shows them. Rendered through a
 * wrapper element with `display: contents` while visible, so it adds no box to
 * the layout (a CSS child selector does see the wrapper). React also pauses a
 * hidden tree's effects; Pyreon does not, so effects keep running while hidden.
 */
export function Activity(props: {
  mode?: 'visible' | 'hidden' | undefined
  children?: VNodeChild
}): VNodeChild {
  return jsx('div', {
    'data-activity': '',
    style: props.mode === 'hidden' ? 'display:none' : 'display:contents',
    children: props.children ?? null,
  })
}

/**
 * React-compatible `<ViewTransition>` — renders its children. React animates
 * their changes with the View Transitions API; Pyreon renders them without
 * the animation (wrap the state update in `document.startViewTransition`
 * yourself if you need it).
 */
export function ViewTransition(props: {
  name?: string | undefined
  children?: VNodeChild
  [key: string]: unknown
}): VNodeChild {
  return props.children ?? null
}

/**
 * React-compatible `cache(fn)`. React memoizes only inside Server Components;
 * on the client its `cache` returns the function unchanged, and so does this.
 */
function reactCache<T extends (...args: never[]) => unknown>(fn: T): T {
  return fn
}
// Exported under React's name; a module-level `cache` binding would shadow
// the local `cache` slot inside `memo`.
export { reactCache as cache }

// ─── React-compatible type exports ──────────────────────────────────────────

export type { CompatContext, CompatContext as Context }
export type { JSX } from './react-jsx'

export type {
  ActionDispatch,
  AnyActionArg,
  Attributes,
  ClassAttributes,
  ComponentClass,
  ComponentType,
  Consumer,
  ConsumerProps,
  ContextType,
  DependencyList,
  Dispatch,
  DispatchWithoutAction,
  EffectCallback,
  ElementType,
  ErrorInfo,
  EventHandler,
  ExoticComponent,
  FC,
  ForwardedRef,
  ForwardRefExoticComponent,
  ForwardRefRenderFunction,
  FunctionComponent,
  Key,
  LazyExoticComponent,
  MemoExoticComponent,
  MutableRefObject,
  NamedExoticComponent,
  PropsWithChildren,
  PropsWithoutRef,
  Provider,
  ProviderExoticComponent,
  ProviderProps,
  ReactElement,
  ReactNode,
  Reducer,
  ReducerState,
  ReducerWithoutAction,
  Ref,
  RefAttributes,
  RefCallback,
  RefObject,
  SetStateAction,
  SuspenseProps,
} from '@pyreon/runtime-dom/compat'
export type JSXElementConstructor<P> = ComponentType<P>
export type PropsWithRef<P> = P & { ref?: RefObject<unknown> | RefCallback<unknown> | null }
export type LegacyRef<T> = Ref<T>
export type Usable<T> = PromiseLike<T> | CompatContext<T>
export type { AriaRole, CSSProperties } from '@pyreon/core'

// The elements of a component, a class and a tag, as `createElement` returns them
export type FunctionComponentElement<P> = ReactElement<P, FunctionComponent<P>>
export type ComponentElement<P, _Instance = unknown> = ReactElement<P, ComponentClass<P>>
export type DOMElement<P, _Element = Element> = ReactElement<P, string>
export type ReactHTMLElement<T> = DOMElement<HTMLAttributes<T>, T>
export type DetailedReactHTMLElement<P, T> = DOMElement<P, T>
export type ReactSVGElement = DOMElement<SVGAttributes, SVGElement>

// What the components and the hooks above take
export type FragmentProps = { children?: ReactNode }
export type ProfilerProps = Parameters<typeof Profiler>[0]
export type ProfilerOnRenderCallback = NonNullable<ProfilerProps['onRender']>
export type ActivityProps = Parameters<typeof Activity>[0]
export type ViewTransitionProps = Parameters<typeof ViewTransition>[0]
export type TransitionStartFunction = ReturnType<typeof useTransition>[1]
export type TransitionFunction = Parameters<TransitionStartFunction>[0]

// The static methods of a class
export type GetDerivedStateFromProps<P, S> = (props: Readonly<P>, state: S) => Partial<S> | null
export type GetDerivedStateFromError<_Props, S> = (error: unknown) => Partial<S> | null

// Event types: see `synthetic-event.ts`
export type {
  AnimationEvent,
  AnimationEventHandler,
  BaseSyntheticEvent,
  ChangeEvent,
  ChangeEventHandler,
  ClipboardEvent,
  ClipboardEventHandler,
  CompositionEvent,
  CompositionEventHandler,
  DragEvent,
  DragEventHandler,
  FocusEvent,
  FocusEventHandler,
  FormEvent,
  FormEventHandler,
  InputEvent,
  InputEventHandler,
  InvalidEvent,
  KeyboardEvent,
  KeyboardEventHandler,
  MouseEvent,
  MouseEventHandler,
  PointerEvent,
  PointerEventHandler,
  ReactEventHandler,
  SubmitEvent,
  SubmitEventHandler,
  SyntheticEvent,
  ToggleEvent,
  ToggleEventHandler,
  Touch,
  TouchEvent,
  TouchEventHandler,
  TouchList,
  TransitionEvent,
  TransitionEventHandler,
  UIEvent,
  UIEventHandler,
  WheelEvent,
  WheelEventHandler,
} from './synthetic-event'

// The props of elements: see `element-props.ts`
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
  ComponentPropsWithoutRef,
  ComponentPropsWithRef,
  ComponentRef,
  DataHTMLAttributes,
  DelHTMLAttributes,
  DetailedHTMLProps,
  DetailsHTMLAttributes,
  DialogHTMLAttributes,
  DOMAttributes,
  ElementRef,
  EmbedHTMLAttributes,
  FieldsetHTMLAttributes,
  FormHTMLAttributes,
  HTMLAttributeAnchorTarget,
  HTMLAttributeReferrerPolicy,
  HTMLAttributes,
  HtmlHTMLAttributes,
  HTMLInputAutoCompleteAttribute,
  HTMLInputTypeAttribute,
  HTMLProps,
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
  SVGProps,
  TableHTMLAttributes,
  TdHTMLAttributes,
  TextareaHTMLAttributes,
  ThHTMLAttributes,
  TimeHTMLAttributes,
  TrackHTMLAttributes,
  VideoHTMLAttributes,
} from './element-props'

// `import React from 'react'`: React is a CommonJS module, so its default import is the module itself.
export * as default from './index'
