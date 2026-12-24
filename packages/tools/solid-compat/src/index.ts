/**
 * @pyreon/solid-compat
 *
 * Fully SolidJS-compatible API powered by Pyreon's reactive engine.
 *
 * Components re-render on state change via the compat JSX runtime wrapper.
 * Signals use Pyreon's native signal system internally (enabling auto-tracking
 * for createEffect/createMemo), while the component body runs inside
 * `runUntracked` to prevent signal reads from being tracked by the reactive
 * accessor. Only the version signal triggers re-renders.
 *
 * USAGE:
 *   import { createSignal, createEffect } from "solid-js"  // aliased by vite plugin
 */

import type {
  ComponentFn,
  Context as CoreContext,
  LazyComponent,
  Props,
  VNodeChild,
  VNodeChildAccessor,
  VNodeChildAtom,
} from '@pyreon/core'
import {
  ErrorBoundary,
  h as pyreonH,
  nativeCompat,
  lazy as pyreonLazy,
  createContext as pyreonCreateContext,
  onMount as pyreonOnMount,
  onUnmount as pyreonOnUnmount,
  provide as pyreonProvide,
  useContext as pyreonUseContext,
  Suspense,
  SuspenseBoundaryContext,
} from '@pyreon/core'
import { _forInstance, _instanceOwner, _instanceScope } from '@pyreon/core/compat'
import { _suspenseHydrating } from '@pyreon/core/internal'
import {
  type EffectScope,
  effectScope,
  getContextOwner,
  getCurrentScope,
  batch as pyreonBatch,
  computed as pyreonComputed,
  createSelector as pyreonCreateSelector,
  effect as pyreonEffect,
  onCleanup as pyreonOnCleanup,
  signal as pyreonSignal,
  runUntracked,
  runWithContextOwner,
  setCurrentScope,
} from '@pyreon/reactivity'
import { _disposeAll, _hasSubscribers, _isPlainRecord, _ownerScope, _requestOwner, _t } from '@pyreon/reactivity/internal'
import { hydrateRoot, mount as pyreonMount } from '@pyreon/runtime-dom'
import {
  getCurrentCtx,
  getHookIndex,
  getRenderingCtx,
  getSignalCtx,
  instanceSlot,
  jsx,
  registerRenderCleanup,
  type RenderContext,
  runPart,
  runServerPart,
  toCompatComponent,
} from './jsx-runtime'
import type { JSX } from './jsx-types'
import { type List, matchRows, type Row } from './rows'
import { _STORE_SIGNAL_CACHE } from './store-signal-cache'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

// ─── Type exports (Solid API surface) ───────────────────────────────────────

/** Solid-compatible read accessor type */
export type Accessor<T> = () => T

/** Solid-compatible setter type */
export type Setter<T> = (v: T | ((prev: T) => T)) => T

/** Solid-compatible signal tuple type */
export type Signal<T> = [Accessor<T>, Setter<T>]

/** Solid-compatible owner type */
export type Owner = EffectScope

/** Solid-compatible component type */
export type Component<P = object> = (props: P) => VNodeChild

/** Props with children that may be left out. */
export type ParentProps<P = object> = P & { children?: VNodeChild }
export type { ParentProps as PropsWithChildren }
export type ParentComponent<P = object> = Component<ParentProps<P>>

/** Props with children that are needed, for example a function. */
export type FlowProps<P = object, C = VNodeChild> = P & { children: C }
export type FlowComponent<P = object, C = VNodeChild> = Component<FlowProps<P, C>>

/** Props without children. */
export type VoidProps<P = object> = P & { children?: never }
export type VoidComponent<P = object> = Component<VoidProps<P>>

export type ValidComponent = keyof JSX.IntrinsicElements | Component<any> | (string & {})

/** The props of a component or an element. */
export type ComponentProps<T extends ValidComponent> =
  T extends Component<infer P> ? P : T extends keyof JSX.IntrinsicElements ? JSX.IntrinsicElements[T] : Props

/** For the `ref` in the props of a component. */
export type Ref<T> = T | ((value: T) => void)

export type JSXElement = JSX.Element

// ─── createSignal ────────────────────────────────────────────────────────────

export type SignalGetter<T> = () => T
export type SignalSetter<T> = (v: T | ((prev: T) => T)) => T

export interface EffectOptions {
  /** Solid's debugger shows it. Here it changes nothing. */
  name?: string
}

export interface CreateSignalOptions<T> extends EffectOptions {
  equals?: false | ((prev: T, next: T) => boolean)
}
export type { CreateSignalOptions as MemoOptions, CreateSignalOptions as SignalOptions }

/**
 * When `equals: false`, Pyreon's internal `Object.is` dedup must be bypassed.
 * We wrap values in a `{ v: T }` box so every `.set()` creates a new reference
 * that passes the internal `Object.is` check. The getter unwraps transparently.
 */
interface Boxed<T> {
  v: T
}

export function createSignal<T>(): [SignalGetter<T | undefined>, SignalSetter<T | undefined>]
export function createSignal<T>(
  initialValue: T,
  options?: CreateSignalOptions<T>,
): [SignalGetter<T>, SignalSetter<T>]
export function createSignal<T>(
  initialValue?: T,
  options?: CreateSignalOptions<T | undefined>,
): [SignalGetter<T | undefined>, SignalSetter<T | undefined>] {
  const ctx = getCurrentCtx()
  if (!ctx) return makeSignal(initialValue, options)

  return (ctx.hooks[getHookIndex()] ??= makeSignal(initialValue, options)) as ReturnType<
    typeof makeSignal<T | undefined>
  >
}

function makeSignal<T>(
  initialValue: T,
  options: CreateSignalOptions<T> | undefined,
): [SignalGetter<T>, SignalSetter<T>] {
  const ctx = getSignalCtx()
  const nextOf = (v: T | ((prev: T) => T), prev: T): T => (typeof v === 'function' ? (v as (prev: T) => T)(prev) : v)
  if (options?.equals === false) {
    const boxed = pyreonSignal<Boxed<T>>({ v: initialValue })

    return [
      () => boxed().v,
      (v) => {
        const next = nextOf(v, boxed.peek().v)
        boxed.set({ v: next }) // a new object always passes Object.is
        ctx?.scheduleRerender()

        return next
      },
    ]
  }
  const value = pyreonSignal<T>(initialValue)

  return [
    () => value(),
    (v) => {
      const prev = value.peek()
      const next = nextOf(v, prev)
      if (shouldSkipUpdate(prev, next, options)) return next
      value.set(next)
      ctx?.scheduleRerender()

      return next
    },
  ]
}

/** What Solid compares values with where nothing else is given. */
export const equalFn = <T>(a: T, b: T): boolean => a === b

/** Solid default: skip update when prev === next. Custom `equals` fn for user-defined comparison. */
function shouldSkipUpdate<T>(prev: T, next: T, options?: CreateSignalOptions<T>): boolean {
  if (typeof options?.equals === 'function') return options.equals(prev, next)
  return prev === next
}

// ─── createEffect ────────────────────────────────────────────────────────────

/**
 * Solid-compatible `createEffect` — creates a reactive side effect. It does not
 * run during a server render, as in Solid.
 *
 * Supports the `(prev) => next` signature with an optional initial value,
 * matching Solid's `createEffect<T>(fn: (prev: T) => T, initialValue: T)`.
 *
 * In component context: hook-indexed, only created on first render. The effect
 * uses Pyreon's native tracking so signal reads are automatically tracked.
 * A re-entrance guard prevents infinite loops from signal writes inside
 * the effect.
 */
interface Owned {
  /** The body it was made in or, for what runs apart from a body, `null`. */
  ctx: RenderContext | null
  /** Give it a cleanup. */
  add: (fn: () => void) => void
  /** Its scope ends the effects made in it. Those of an effect or a memo have to be given to it. */
  isRoot: boolean
}

/**
 * The innermost effect, memo or root that runs now. Solid's `onCleanup` belongs
 * to it: the cleanup runs before its next run and when it ends, not when the
 * component is unmounted. It counts only for code of its own `ctx`, not for the
 * body of a component that it caused to render.
 */
let _owner: Owned | null = null

function runOwned<T>(owner: Owned | null, fn: () => T): T {
  const outer = _owner
  _owner = owner
  try {
    return fn()
  } finally {
    _owner = outer
  }
}

const inEffect: Owned = { ctx: null, add: pyreonOnCleanup, isRoot: false }

/** An owner that keeps what it gets until `end()`: that of a memo or a resource. */
function ownRun(): { owned: Owned; end: () => void } {
  let cleanups: (() => void)[] = []

  return {
    owned: { ctx: null, add: (cleanup) => cleanups.push(cleanup), isRoot: false },
    end() {
      if (cleanups.length === 0) return
      const due = cleanups
      cleanups = []
      runUntracked(() => _disposeAll(due))
    },
  }
}

/** An effect made in an effect or a memo ends with the run that made it. */
function endWithRun(stop: () => void): void {
  if (_owner !== null && !_owner.isRoot && getCurrentCtx() === null) _owner.add(stop)
}

/** The `createEffect` that runs now, as the reactivity knows it. */
let _running: unknown = null

/** The running code is an effect's own, and not of a page or a memo that it caused. */
const isEffect = (): boolean =>
  _running !== null && (_t.e === _running || (_t.e === null && getCurrentCtx() === null))

export function createEffect<T>(
  fn: ((prev?: T) => T) | (() => void),
  initialValue?: T,
  _options?: EffectOptions,
): void {
  if (!_requestOwner()) startEffect(fn, initialValue, true)
}

/** `quiet`: what it reads makes no `<Suspense>` wait. */
function startEffect<T>(fn: ((prev?: T) => T) | (() => void), initialValue: T | undefined, quiet: boolean): void {
  const ctx = getCurrentCtx()
  const idx = ctx ? getHookIndex() : 0
  if (ctx && idx < ctx.hooks.length) return // Already registered on first render

  const component = getSignalCtx()
  let prevValue = initialValue
  let running = false
  const run = () => runPart(component, () => (fn as (prev?: T) => T)(prevValue))
  const make = () =>
    pyreonEffect(() => {
      // In a component, a write to what the effect reads does not start it again.
      if (ctx && running) return
      const outer = _running
      running = true
      _running = quiet ? _t.e : null
      try {
        const result = runOwned(inEffect, run)
        if (result !== undefined) prevValue = result
      } finally {
        _running = outer
        running = false
      }
    })
  if (ctx) ctx.hooks[idx] = _forInstance(ctx, make)
  else {
    const e = make()
    endWithRun(() => e.dispose())
  }
}

// ─── createRenderEffect ──────────────────────────────────────────────────────

/**
 * Solid-compatible `createRenderEffect` — same as createEffect in a browser.
 * In Solid, this runs during the render phase; here it runs as a Pyreon effect.
 * During a server render it runs once and never again, as in Solid.
 */
export function createRenderEffect<T>(
  fn: ((prev?: T) => T) | (() => void),
  initialValue?: T,
  _options?: EffectOptions,
): void {
  if (_requestOwner()) runServerPart(getCurrentCtx(), () => runUntracked(() => fn(initialValue)))
  else startEffect(fn, initialValue, false)
}

// ─── createComputed (legacy Solid API) ───────────────────────────────────────

export { createRenderEffect as createComputed }

// ─── createMemo ──────────────────────────────────────────────────────────────

/**
 * Solid-compatible `createMemo` — derives a value from reactive sources.
 *
 * Supports the `(prev) => next` signature with an optional initial value,
 * matching Solid's `createMemo<T>(fn: (prev: T) => T, initialValue: T)`.
 *
 * `equals` says when a new value is the old one, so nobody hears of it; `false`
 * is never.
 *
 * In component context: hook-indexed, only created on first render.
 * Uses Pyreon's native computed for auto-tracking.
 * During a server render it computes once and keeps that value, as in Solid.
 */
export function createMemo<T>(
  fn: ((prev?: T) => T) | (() => T),
  initialValue?: T,
  options?: CreateSignalOptions<T>,
): () => T {
  const ctx = getCurrentCtx()
  if (_requestOwner()) {
    const value = runServerPart(ctx, () => runUntracked(() => fn(initialValue)))

    return () => value
  }
  if (!ctx) {
    const memo = makeMemo(fn, initialValue, options)
    runAtEnd(memo.dispose)

    return memo.read
  }
  const memo = (ctx.hooks[getHookIndex()] ??= _forInstance(ctx, () => makeMemo(fn, initialValue, options))) as Memo<T>
  // A component that is kept may stand below another `<Suspense>` than at its
  // last render, one that does not know yet what it waits for.
  memo.owner = getContextOwner()
  for (const wait of memo.reads) wait(true)

  return memo.read
}

interface Memo<T> {
  read: () => T
  /** Where it is: the `<Suspense>` around this waits for what the memo reads. */
  owner: EffectScope | null
  /** The resources it read last. */
  reads: MadeResource<unknown>['wait'][]
  dispose: () => void
}

/** `reads` of the memo that is computed now. */
let _memoReads: Memo<unknown>['reads'] | null = null

function makeMemo<T>(
  fn: (prev?: T) => T,
  initialValue: T | undefined,
  options?: CreateSignalOptions<T>,
): Memo<T> {
  const isSame = options?.equals
  let isFirst = true
  const component = getSignalCtx()
  let prev = initialValue
  let failed: { error: unknown } | null = null
  const { owned, end: endRun } = ownRun()
  const run = () => runPart(component, () => fn(prev))
  const compute = (): T | typeof failed => {
    const outer = _memoReads
    _memoReads = memo.reads = []
    failed = null
    endRun()
    try {
      const next = runWithContextOwner(memo.owner, () => runOwned(owned, run))
      const stays = !isFirst && isSame && isSame(prev as T, next)
      isFirst = false

      return stays ? (prev as T) : (prev = next)
    } catch (error) {
      return (failed = { error })
    } finally {
      _memoReads = outer
    }
  }
  const value = pyreonComputed(compute, isSame === false ? { equals: () => false } : undefined)
  const memo: Memo<T> = {
    owner: getContextOwner(),
    reads: [],
    // Whoever shows the memo gets its error, as in Solid.
    read: () => {
      const result = value()
      if (failed) throw failed.error

      return result as T
    },
    dispose() {
      keepHot.dispose()
      value.dispose()
      endRun()
    },
  }
  // Eager, as in Solid: computed now and on every change, not on first read:
  // `fn` sees each intermediate `prev`, and side effects in it run when the
  // dependency changes.
  const keepHot = pyreonEffect(() => void memo.read())

  return memo
}

// ─── createRoot ──────────────────────────────────────────────────────────────

export function createRoot<T>(fn: (dispose: () => void) => T): T {
  const scope = effectScope()
  const prev = getCurrentScope()
  const ctx = getCurrentCtx()
  const make = () => fn(() => scope.dispose())
  setCurrentScope(scope)
  try {
    // In a browser the body of a component runs again and makes its roots again,
    // so there the component stays the owner of what the body registers.
    if (ctx !== null && !_requestOwner()) return make()

    return runOwned({ ctx, add: (cleanup) => scope.add(cleanup), isRoot: true }, make)
  } finally {
    setCurrentScope(prev)
  }
}

// ─── on ──────────────────────────────────────────────────────────────────────

type AccessorArray = readonly (() => unknown)[]
type OnEffectFunction<D, V> = (input: D, prevInput: D | undefined, prev: V | undefined) => V

export function on<S extends (() => unknown) | AccessorArray, V>(
  deps: S,
  fn: OnEffectFunction<
    S extends () => infer R ? R : S extends readonly (() => infer R)[] ? R[] : never,
    V
  >,
  options?: { defer?: boolean },
): () => V | undefined {
  type D = S extends () => infer R ? R : S extends readonly (() => infer R)[] ? R[] : never

  let prevInput: D | undefined
  let prevValue: V | undefined
  let initialized = false

  return () => {
    // Read dependencies to register tracking
    const input: D = (
      Array.isArray(deps) ? (deps as (() => unknown)[]).map((d) => d()) : (deps as () => unknown)()
    ) as D

    if (!initialized) {
      initialized = true
      if (options?.defer) {
        // When defer=true, skip the first execution — just capture deps
        prevInput = input
        return prevValue
      }
      // Untracked like every later call: Solid's `on` tracks only `deps`.
      prevValue = runUntracked(() => fn(input, undefined, undefined))
      prevInput = input
      return prevValue
    }

    const result = runUntracked(() => fn(input, prevInput, prevValue))
    prevInput = input
    prevValue = result
    return result
  }
}

// ─── batch ───────────────────────────────────────────────────────────────────

export { pyreonBatch as batch }

// ─── untrack ─────────────────────────────────────────────────────────────────

export { runUntracked as untrack }

/** Solid's `getListener`: what follows the signals that are read now, or `null`. */
export const getListener = (): (() => void) | null => _t.e

// ─── onMount / onCleanup ─────────────────────────────────────────────────────

/**
 * Solid-compatible `onMount` — runs once after the component's first render.
 *
 * It runs with the component as its owner, as in Solid: an `onCleanup`, an
 * effect or a memo created inside it ends when the component is removed. A
 * function it returns is a cleanup too.
 */
export function onMount(fn: () => void): void {
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx < ctx.hooks.length && ctx.isMounted) return
    ctx.hooks[idx] = true
    const run = () => {
      const scope = _instanceScope(ctx)
      const cleanup: unknown = scope.runInScope(fn)
      if (typeof cleanup === 'function') scope.add(cleanup as () => void)
    }
    ctx.pendingEffects.push({ fn: run, deps: undefined, cleanup: undefined })
    return
  }

  if (_requestOwner()) return
  // In an effect, a memo or a root: once what they are part of is on the page.
  const place = getContextOwner()
  let cleanups: (() => void)[] | null = []
  const isOwned = runAtEnd(() => {
    const due = cleanups ?? []
    cleanups = null
    _disposeAll(due)
  })
  if (!isOwned) return pyreonOnMount(fn)
  queueMicrotask(() => {
    if (cleanups === null) return
    const add = (cleanup: () => void) => cleanups?.push(cleanup)
    const own = () => runOwned({ ctx: null, add, isRoot: false }, fn)
    const cleanup = runUntracked(() => runWithContextOwner(place, own))
    if (typeof cleanup === 'function') add(cleanup)
  })
}

/**
 * Solid-compatible `onCleanup` — registers `fn` on the current owner, as Solid
 * does: inside a `createEffect` it runs before the effect re-runs and when it
 * is disposed; in a component it runs on unmount; inside `createRoot` it runs
 * when the root is disposed. (It used to always mean "component unmount", so an
 * effect's cleanup never ran between runs, and a root's never ran at all.)
 * A root made in the body of a component, in a browser, leaves this to the
 * component. On a server the root owns it, and a component ends with the request.
 */
export function onCleanup(fn: () => void): void {
  if (!runAtEnd(fn)) pyreonOnUnmount(fn)
}

/**
 * Give `fn` to the owner of the running code, the innermost first: an effect,
 * a root, a component, the scope or the server request around them. `false`
 * when nothing owns it, for example at the top level of a module.
 */
function runAtEnd(fn: () => void): boolean {
  const ctx = getCurrentCtx()
  if (_owner !== null && _owner.ctx === ctx) _owner.add(fn)
  else if (ctx) registerRenderCleanup(ctx, fn)
  else {
    const scope = _ownerScope()
    if (!scope) return false
    scope.add(fn)
  }

  return true
}

// ─── createSelector ──────────────────────────────────────────────────────────

/**
 * Solid-compatible `createSelector`: tells for a key whether it is the value of
 * `source`, or what `matches` says. Only the readers of a key whose answer
 * changes run again.
 */
export function createSelector<T, U = T>(
  source: () => T,
  matches?: (key: U, value: T) => boolean,
): (key: U) => boolean {
  const answer = (key: U, value: T): boolean => (matches ? matches(key, value) : (key as unknown) === value)
  if (_requestOwner()) return (key) => runUntracked(() => answer(key, source()))
  const make = () => {
    const value = pyreonComputed(source)
    const is = matches ? selectBy(value, matches) : (pyreonCreateSelector(value) as unknown as (key: U) => boolean)

    // Who does not follow the answer gets it from the value, as effects may not have run yet.
    return (key: U) => (_t.e ? is(key) : answer(key, value()))
  }
  const ctx = getCurrentCtx()

  return ctx ? instanceSlot(ctx, make) : make()
}

function selectBy<T, U>(source: () => T, matches: (key: U, value: T) => boolean): (key: U) => boolean {
  const answers = new Map<U, ReturnType<typeof pyreonSignal<boolean>>>()
  let value!: T
  /** Drops the keys that nobody reads any more when there are this many. */
  let sweepAt = 512
  const sweep = () => {
    for (const [key, answer] of answers) if (!_hasSubscribers(answer)) answers.delete(key)
    sweepAt = answers.size * 2 + 512
  }
  pyreonEffect(() => {
    value = source()
    runUntracked(() => {
      sweep()
      pyreonBatch(() => {
        for (const [key, answer] of answers) answer.set(matches(key, value))
      })
    })
  })

  return (key) => {
    let answer = answers.get(key)
    if (!answer) {
      if (answers.size >= sweepAt) sweep()
      answer = pyreonSignal(matches(key, value))
      answers.set(key, answer)
    }

    return answer()
  }
}

// ─── mergeProps ──────────────────────────────────────────────────────────────

/** The props of what `mergeProps` takes: props, a function that returns them, or nothing. */
type PropsOf<S> = S extends () => infer R ? PropsOf<R> : S extends object ? S : object

/** `B` over `A`, which stays where `B` may be `undefined`. */
type Merged<A, B> = Omit<A, keyof B> & {
  [K in keyof B]-?: undefined extends B[K] ? Exclude<B[K], undefined> | (K extends keyof A ? A[K] : undefined) : B[K]
}

export type MergeProps<T extends readonly unknown[]> = T extends readonly [infer Only]
  ? PropsOf<Only>
  : T extends readonly [...infer Before, infer Last]
    ? Merged<MergeProps<Before>, PropsOf<Last>>
    : object

/** A live prop is a getter: it moves on as one. */
function copyProp(target: object, key: PropertyKey, { get, value }: PropertyDescriptor): void {
  Object.defineProperty(target, key, {
    ...(get ? { get } : { value, writable: true }),
    enumerable: true,
    configurable: true,
  })
}

/** A prop over `before`, which stays while the prop is `undefined`. */
function overProp(source: object, prop: PropertyDescriptor, before: PropertyDescriptor | undefined): PropertyDescriptor {
  const get = prop.get?.bind(source)
  if (!get) return before && prop.value === undefined ? before : prop
  if (!before) return { get }

  return {
    get: () => {
      const value = get()
      if (value !== undefined) return value

      return before.get ? before.get() : before.value
    },
  }
}

function merge(sources: readonly unknown[]): object {
  const target = {}
  for (const source of sources) {
    if (typeof source !== 'object' || source === null) continue
    for (const key of Reflect.ownKeys(source)) {
      const prop = Object.getOwnPropertyDescriptor(source, key)
      if (prop) copyProp(target, key, overProp(source, prop, Object.getOwnPropertyDescriptor(target, key)))
    }
  }

  return target
}

/**
 * Solid-compatible `mergeProps`: the props of all sources, the last one first.
 * One that is `undefined` leaves the prop of the source before it, so defaults
 * hold. A live prop stays live, and a source may be a function.
 */
export function mergeProps<T extends readonly unknown[]>(...sources: [...T]): MergeProps<T> {
  if (!sources.some((source) => typeof source === 'function')) return merge(sources) as MergeProps<T>
  const merged = createMemo(() => merge(sources.map((source) => (typeof source === 'function' ? source() : source))))

  return new Proxy(
    {},
    {
      get: (_target, key) => Reflect.get(merged(), key),
      has: (_target, key) => key in merged(),
      ownKeys: () => Reflect.ownKeys(merged()),
      getOwnPropertyDescriptor: (_target, key) => Object.getOwnPropertyDescriptor(merged(), key),
    },
  ) as MergeProps<T>
}

// ─── splitProps ──────────────────────────────────────────────────────────────

type Names<T> = readonly (keyof T)[]

export type SplitProps<T, K extends readonly Names<T>[]> = [
  ...{ [At in keyof K]: Pick<T, K[At][number]> },
  Omit<T, K[number][number]>,
]

/**
 * Solid-compatible `splitProps`: one object for each list of names, and one
 * with the other props. A name that is in two lists goes to the first.
 */
export function splitProps<T extends object, K extends [Names<T>, ...Names<T>[]]>(
  props: T,
  ...lists: K
): SplitProps<T, K> {
  if (process.env.NODE_ENV !== 'production' && !lists.every(Array.isArray)) {
    throw new TypeError(
      "[Pyreon] splitProps takes a list of names for each part, as in Solid: splitProps(props, ['a', 'b']) or splitProps(props, ['a'], ['b']).",
    )
  }
  const parts: object[] = [...lists, null].map(() => ({}))
  const descriptors = Object.getOwnPropertyDescriptors(props)
  for (const key of Reflect.ownKeys(descriptors)) {
    const desc = (descriptors as PropertyDescriptorMap)[key as string]
    if (!desc) continue
    const at = lists.findIndex((names) => names.includes(key as keyof T))
    copyProp(parts.at(at) as object, key, desc)
  }

  return parts as SplitProps<T, K>
}

// ─── children ────────────────────────────────────────────────────────────────

export type ResolvedChildren = VNodeChildAtom | VNodeChildAtom[]
export type ChildrenReturn = Accessor<ResolvedChildren> & { toArray: () => VNodeChildAtom[] }

/** Calls every function without arguments and puts all lists into one. */
function resolveChildren(content: VNodeChild): ResolvedChildren {
  if (typeof content === 'function' && content.length === 0) return resolveChildren(content())
  if (!Array.isArray(content)) return content as VNodeChildAtom

  return content.flatMap((child) => resolveChildren(child))
}

/**
 * Solid-compatible `children`: the children as they are shown, for a component
 * that looks at them. What a function child reads makes the component render again.
 */
export function children(fn: () => VNodeChild): ChildrenReturn {
  const ctx = getCurrentCtx()
  const given = createMemo(fn)
  const resolved = createMemo(() => resolveChildren(given()))
  if (ctx) {
    const shown = instanceSlot(ctx, () => {
      const last = { content: resolved() }
      createEffect(() => {
        if (resolved() !== last.content) ctx.scheduleRerender()
      })

      return last
    })
    // New children come with a render of the parent, which this one is part of.
    shown.content = resolved()
  }

  return Object.assign(() => resolved(), {
    toArray() {
      const content = resolved()
      if (Array.isArray(content)) return content

      return content === null || content === undefined ? [] : [content]
    },
  })
}

// ─── lazy ────────────────────────────────────────────────────────────────────

/**
 * Solid-compatible `lazy()`. Loading starts on first use (first render, first
 * `<Suspense>` check, or `preload()`), not at definition — Solid's semantics.
 *
 * `@pyreon/core`'s `lazy()` owns the load: what waits for it (`<Suspense>`, the
 * SSR renderers, hydration), who shows a failure, and that the next use after
 * a failure loads again. This adds the two things that are Solid's: the loaded
 * component is mounted the way `jsx()` would mount it, and `preload()` gives
 * the module. The lazy is marked `nativeCompat` so `jsx()` does not wrap it,
 * which would hide core's side of it.
 */
export function lazy<P extends Props>(
  loader: () => Promise<{ default: ComponentFn<P> }>,
): LazyComponent<P> & { preload: () => Promise<{ default: ComponentFn<P> }> } {
  let chunk: ReturnType<typeof loader>
  let given: typeof chunk | null = null
  const Lazy = pyreonLazy<P>(() => {
    // A loader that throws rejects, for `preload()` too.
    chunk = (async () => loader())()
    given = null

    return chunk.then((module) => ({ default: toCompatComponent(module.default) }))
  })
  const { preload: start } = Lazy
  const preload = () => {
    const settled = start()
    if (given === null) {
      given = settled.then(() => chunk)
      // The page shows the failure, so a caller may leave the promise alone.
      given.catch(() => {})
    }

    return given
  }

  return Object.assign(nativeCompat(Lazy), { preload })
}

// ─── createContext / useContext ───────────────────────────────────────────────

export type ContextProviderComponent<T> = FlowComponent<{ value: T }>

/** A context of `@pyreon/core` with the component that gives its value. */
export interface SolidContext<T> extends CoreContext<T> {
  Provider: ContextProviderComponent<T>
}

export type { SolidContext as Context }

/** Solid-compatible `createContext`. Without a default its value can be `undefined`. */
export function createContext<T>(defaultValue?: undefined, options?: EffectOptions): SolidContext<T | undefined>
export function createContext<T>(defaultValue: T, options?: EffectOptions): SolidContext<T>
export function createContext<T>(defaultValue: T): SolidContext<T> {
  const context = pyreonCreateContext(defaultValue)
  const Provider: ContextProviderComponent<T> = (props) => {
    pyreonProvide(context, props.value)

    return props.children ?? null
  }

  return { ...context, Provider: nativeCompat(Provider) }
}

/** The nearest value of a context of this package or of `@pyreon/core`, or its default when there is none. */
export function useContext<T>(context: CoreContext<T>): T {
  const value = pyreonUseContext(context)

  return value === undefined ? context.defaultValue : value
}

// ─── getOwner / runWithOwner ─────────────────────────────────────────────────

export function getOwner(): EffectScope | null {
  const ctx = getCurrentCtx()

  return ctx ? _instanceOwner(ctx) : getCurrentScope()
}

export function runWithOwner<T>(owner: EffectScope | null, fn: () => T): T {
  const prev = getCurrentScope()
  setCurrentScope(owner)
  try {
    return fn()
  } finally {
    setCurrentScope(prev)
  }
}

// ─── createResource ─────────────────────────────────────────────────────────

/**
 * Solid-compatible resource — async data fetching with reactive source tracking.
 * Returns `[resource, { mutate, refetch }]` where `resource()` is the data accessor
 * with `.loading`, `.error`, `.latest`, and `.state` reactive properties.
 *
 * `.state` mirrors real SolidJS's `Resource.state` and is one of:
 * - `'unresolved'` — nothing was asked for yet
 * - `'pending'`    — the first request is running
 * - `'ready'`      — has an answer or an `initialValue`, no request is running
 * - `'refreshing'` — a later request is running
 * - `'errored'`    — the last request failed
 *
 * While the first request is running, `resource()` is `undefined`, and the
 * `<Suspense>` around the place that reads it waits. A later request makes it
 * wait again, but not for a reader of `.latest`, nor inside `startTransition`.
 */
export type ResourceState =
  | 'unresolved'
  | 'pending'
  | 'ready'
  | 'refreshing'
  | 'errored'

export interface Resource<T> {
  (): T | undefined
  loading: boolean
  error: Error | undefined
  latest: T | undefined
  state: ResourceState
}

/** With an `initialValue` there always is one. */
export interface InitializedResource<T> extends Resource<T> {
  (): T
  latest: T
}

export interface ResourceFetcherInfo<T, R = unknown> {
  /** The last value. */
  value: T | undefined
  /** What `refetch()` was called with, `true` without an argument, and `false` when the source asks. */
  refetching: R | boolean
}

export type ResourceFetcher<S, T, R = unknown> = (source: S, info: ResourceFetcherInfo<T, R>) => Promise<T> | T

export interface ResourceActions<T, R = unknown> {
  mutate: SignalSetter<T>
  /** Resolves with the answer, or with `undefined` when it fails: `error` says why. */
  refetch: (info?: R) => Promise<T | undefined> | T | undefined
}

export interface ResourceOptions<T> {
  initialValue?: T
}

export type ResourceReturn<T, R = unknown> = [Resource<T>, ResourceActions<T | undefined, R>]
export type InitializedResourceReturn<T, R = unknown> = [InitializedResource<T>, ResourceActions<T, R>]

type Falsy = false | null | undefined
/** Another value asks again. `false`, `null` and `undefined` ask for nothing. */
export type ResourceSource<S> = S | Falsy | (() => S | Falsy)

export function createResource<T, R = unknown>(
  fetcher: ResourceFetcher<true, T, R>,
  options: ResourceOptions<NoInfer<T>> & { initialValue: NoInfer<T> },
): InitializedResourceReturn<T, R>
export function createResource<T, R = unknown>(
  fetcher: ResourceFetcher<true, T, R>,
  options?: ResourceOptions<NoInfer<T>>,
): ResourceReturn<T, R>
export function createResource<T, S, R = unknown>(
  source: ResourceSource<S>,
  fetcher: ResourceFetcher<S, T, R>,
  options: ResourceOptions<NoInfer<T>> & { initialValue: NoInfer<T> },
): InitializedResourceReturn<T, R>
export function createResource<T, S, R = unknown>(
  source: ResourceSource<S>,
  fetcher: ResourceFetcher<S, T, R>,
  options?: ResourceOptions<NoInfer<T>>,
): ResourceReturn<T, R>
export function createResource<T, S, R>(
  sourceOrFetcher: ResourceSource<S> | ResourceFetcher<true, T, R>,
  fetcherOrOptions?: ResourceFetcher<S, T, R> | ResourceOptions<T>,
  maybeOptions?: ResourceOptions<T>,
): ResourceReturn<T, R> {
  const [source, fetcher, options] = (
    typeof fetcherOrOptions === 'function'
      ? [sourceOrFetcher, fetcherOrOptions, maybeOptions]
      : [true, sourceOrFetcher, fetcherOrOptions]
  ) as [ResourceSource<S>, ResourceFetcher<S, T, R>, ResourceOptions<T> | undefined]
  const ctx = getCurrentCtx()
  // Once per component, as in Solid, where the body runs once. The body runs
  // again on every update here, and each run used to start another request.
  const { made, start, wait } = ctx
    ? instanceSlot(ctx, () => {
        const resource = makeResource(source, fetcher, options)
        rerenderOn(ctx, resource.follow)

        return resource
      })
    : makeResource(source, fetcher, options)
  // Nothing follows the source on a server, so each run of a body that waited
  // for another resource asks again.
  if (_requestOwner()) start()
  // Whatever is around this must not follow the state of the resource.
  runUntracked(() => wait(false))

  return made
}

interface MadeResource<T, R = unknown> {
  made: ResourceReturn<T, R>
  /** Send the first request, unless it was sent. */
  start: () => void
  /** The component that made the resource, or `read` it, waits for a running request. */
  wait: (read: boolean) => void
  /** Reads everything a page can show of it. */
  follow: () => unknown
}

/**
 * A resource is still loading. Where the page is new in a browser, the nearest
 * `<Suspense>` shows its fallback until the data is there, once the resource is
 * read. A server sends the content with its data, so the component that made or
 * read the resource waits. It also waits while that content is hydrated: the
 * server's nodes stand until then. The boundary is above the component, or the
 * component makes it itself. Without one nobody waits, as in Solid. And as
 * there, it waits until the resource is answered or removed, also when who read
 * it is gone (`register(…, null)`).
 *
 * Where a component could wait it is held in any case, with nothing `pending`
 * too: the browser may have the data already (a warm cache), and it has to find
 * the same components around the content as the server wrote.
 */
function suspend(pending: Promise<unknown> | undefined, read: boolean): void {
  const ctx = getRenderingCtx()
  const waits = !!ctx?.hold || _requestOwner() !== null || _suspenseHydrating()
  if (!pending && !(ctx && waits)) return
  const above = pyreonUseContext(SuspenseBoundaryContext)
  if (ctx === null) {
    // Read by an accessor. Where the page waits, the maker of the resource does.
    if (pending && read && !waits) above?.register(pending, null)
  } else if (read || waits) {
    const before = ctx.boundary
    ctx.boundary = (own, content) => {
      const inside = before ? before(own, content) : content
      if (waits) {
        if (own || above) holdFor(ctx, pending)
      } else if (own) return pyreonH(Reading, { pending }, inside)
      else if (pending) above?.register(pending, null)

      return inside
    }
  }
}

/** Content of a `<Suspense>` that was read before the boundary was made. */
const Reading = /* @__PURE__ */ nativeCompat(
  (props: { pending: Promise<unknown>; children?: VNodeChild }): VNodeChild => {
    pyreonUseContext(SuspenseBoundaryContext)?.register(props.pending, null)

    return props.children
  },
)

/** What each waiting component waits for. */
const _loading = new WeakMap<RenderContext, Set<Promise<unknown>>>()

function holdFor(ctx: RenderContext, pending: Promise<unknown> | undefined): void {
  const loading = _loading.get(ctx) ?? new Set()
  _loading.set(ctx, loading)
  if (pending) loading.add(pending)
  ctx.hold = (first, start, commit) => {
    let run = first
    const owner = getContextOwner()
    let isShown = false
    ctx.unmountCallbacks.push(() => {
      if (!isShown) run.drop()
    })
    // An accessor, so the effects of the component find its content mounted.
    const content = () => {
      isShown = true
      if (!run.failed) commit()

      return run.show() as VNodeChildAtom
    }
    const waited = async () => {
      while (loading.size > 0 && !ctx.unmounted) {
        const settled = Promise.allSettled(loading)
        loading.clear()
        await settled
        if (ctx.unmounted) break
        run.drop()
        run = runWithContextOwner(owner, start)
      }
      ctx.hold = undefined

      return content
    }
    if (loading.size > 0) return pyreonH(Held, { content: waited() })
    ctx.hold = undefined

    return pyreonH(Held, { content })
  }
}

/** Async while there is something to wait for: every renderer waits and keeps its place. */
const Held = /* @__PURE__ */ nativeCompat(
  (props: { content: VNodeChildAccessor | Promise<VNodeChildAccessor> }) =>
    props.content as VNodeChild,
)

/** Render the component again whenever what `read` returns may have changed. */
function rerenderOn(ctx: RenderContext, read: () => unknown): void {
  createEffect(on(read, () => ctx.scheduleRerender(), { defer: true }))
}

const isPromise = <T>(value: Promise<T> | T): value is Promise<T> =>
  typeof value === 'object' && value !== null && 'then' in value

const toError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

function waiting() {
  let end = () => {}
  const until = new Promise<void>((resolve) => {
    end = resolve
  })

  return { until, end, keeps: false }
}

function makeResource<T, S, R>(
  source: ResourceSource<S>,
  fetcher: ResourceFetcher<S, T, R>,
  options: ResourceOptions<T> | undefined,
): MadeResource<T, R> {
  const place = getContextOwner()
  /** Ends with the value of the source that it asks for, or with the resource. */
  const { owned, end } = ownRun()
  /** There was an answer, or an initial value stands for one. */
  let resolved = options !== undefined && 'initialValue' in options
  const [data, setData] = createSignal<T | undefined>(options?.initialValue)
  const [error, setError] = createSignal<Error | undefined>(undefined)
  const [state, setState] = createSignal<ResourceState>(resolved ? 'ready' : 'unresolved')
  const loading = () => state() === 'pending' || state() === 'refreshing'

  // Read twice: by the effect that follows it, and for each request.
  const lookup =
    typeof source === 'function' && !_requestOwner() ? pyreonComputed(source as () => S | Falsy) : source
  let asked = false
  /** A request was sent just now, so `refetch()` sends no second one. */
  let isNew = false
  // Only the last request counts. The answer to an earlier one that is slower
  // would overwrite a newer value.
  let last = 0
  /** Until the last request is answered. `keeps`: the page shows the old value meanwhile. */
  let running: ReturnType<typeof waiting> | undefined

  const finish = (request: number, answer?: { value: T } | { error: unknown }): void => {
    if (request !== last) {
      if (process.env.NODE_ENV !== 'production')
        _countSink.__pyreon_count__?.('solid-compat.createResource.staleDiscarded')
      return
    }
    const ended = running
    running = undefined
    if (answer) resolved = true
    const failure = answer && 'error' in answer ? toError(answer.error) : undefined
    try {
      pyreonBatch(() => {
        if (answer && 'value' in answer) setData(() => answer.value)
        setError(() => failure)
        setState(failure ? 'errored' : resolved ? 'ready' : 'unresolved')
      })
    } catch (err) {
      // What shows the value throws the error of a failed request. It is
      // reported or shown there, so it is not one of the request once more.
      if (err !== failure) throw err
    } finally {
      ended?.end()
    }
  }

  const load = (refetching: R | boolean): Promise<T | undefined> | T | undefined => {
    if (refetching !== false && isNew) return undefined
    isNew = false
    const key = typeof lookup === 'function' ? (lookup as () => S | Falsy)() : lookup
    const request = ++last
    // Nothing to ask for, and a request that is running is not needed any more.
    if (key === false || key === null || key === undefined) return void finish(request)
    asked = true
    const ask = () => fetcher(key, { value: data(), refetching })
    let answer: Promise<T> | T
    try {
      answer = runWithContextOwner(place, () => runPart(null, () => runOwned(owned, ask)))
    } catch (err) {
      return void finish(request, { error: err })
    }
    if (!isPromise(answer)) {
      finish(request, { value: answer })

      return answer
    }
    isNew = true
    queueMicrotask(() => {
      isNew = false
    })
    running ??= waiting()
    running.keeps = resolved && _transition !== null
    _transition?.push(running.until)
    setState(resolved ? 'refreshing' : 'pending')

    return answer.then(
      (value) => {
        finish(request, { value })

        return value
      },
      (err) => void finish(request, { error: err }),
    )
  }
  // What the fetcher reads or writes is its own business.
  const refetch = (info: R | boolean = true) => runUntracked(() => load(info))
  const start = () => {
    if (!asked) refetch(false)
  }
  const wait = (read: boolean) => {
    suspend(loading() && running && !(read && running.keeps) ? running.until : undefined, read)
  }

  // Whoever waits for a resource that is removed waits no longer.
  runAtEnd(() => {
    last++
    running?.end()
    running = undefined
    end()
  })
  if (_requestOwner()) {
    // `createResource` starts it.
  } else if (typeof lookup === 'function') {
    // Only another value of the source asks for another request.
    createRenderEffect(
      on(lookup as () => S | Falsy, () => {
        end()
        load(false)
      }),
    )
  } else start()

  const value = (): T | undefined => {
    const err = error()
    // The nearest `<ErrorBoundary>` shows it, until another request is running.
    if (err && !loading()) throw err

    return data()
  }
  const read = (): T | undefined => {
    // As in Solid, the page waits for what it shows, not for what an effect reads.
    if (!isEffect()) {
      _memoReads?.push(wait)
      wait(true)
    }

    return value()
  }
  const resource = Object.defineProperties(read, {
    loading: { get: loading, enumerable: true },
    error: { get: error, enumerable: true },
    latest: { get: () => (resolved ? value() : read()), enumerable: true },
    state: { get: state, enumerable: true },
  }) as Resource<T>

  return {
    made: [resource, { mutate: setData, refetch }],
    start,
    wait,
    follow: () => [state(), error(), data()],
  }
}

// ─── Deep clone (structuredClone replacement) ──────────────────────────────

/**
 * Deep clones plain objects and arrays. Functions, DOM nodes, class instances,
 * and other non-plain values are kept by reference — `structuredClone` would
 * throw on them.
 */
function deepClone<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map((item) => deepClone(item)) as unknown as T
  // Don't clone DOM nodes, class instances, etc. — copy by reference
  if (obj.constructor !== Object && obj.constructor !== Array) return obj
  const result = {} as Record<string, unknown>
  for (const key of Object.keys(obj as object)) {
    result[key] = deepClone((obj as Record<string, unknown>)[key])
  }
  return result as T
}

// ─── createStore / produce ──────────────────────────────────────────────────

/**
 * Solid-compatible `createStore` — creates a deeply reactive proxy-based store.
 *
 * Returns `[store, setStore]` where:
 * - `store` is a recursive proxy that lazily creates per-path signals for fine-grained tracking
 * - `setStore` supports Solid's path-based setter API:
 *   - `setStore('key', value)` — set a top-level key
 *   - `setStore('nested', 'key', value)` — set a nested path
 *   - `setStore('key', prev => next)` — functional update at a path
 *   - `setStore('todos', 0, 'done', true)` — numeric index into arrays
 *   - `setStore('todos', t => t.done, 'text', 'x')` — filter predicate on arrays
 *   - `setStore(fn)` — mutator function (receives a draft clone)
 */
export type SetStoreFunction<_T> = {
  (...args: unknown[]): void
}

/**
 * Soft cap for per-path signal cache. Signals beyond this count get
 * subject to a subscriber-aware sweep after each updateRaw() — only
 * signals with NO active subscribers / direct-updaters are evicted, so
 * actively-tracked reads always survive (correctness preserved).
 *
 * Without the sweep, stores with dynamic key spaces (dictionaries,
 * pagination, log streams) accumulated one signal per unique read-path
 * string for the lifetime of the store — e.g. `store.items[0]` through
 * `store.items[100000]` produces 100k signal entries. With realistic
 * effect lifetimes most reads come from now-disposed effects, so the
 * sweep reclaims the bulk of the memory while leaving the hot set
 * intact.
 */
const STORE_SIGNAL_SWEEP_THRESHOLD = 256

/**
 * Brand for store updaters that return the COMPLETE next value (`produce`,
 * `reconcile`): `setStore` replaces with their result instead of merging it.
 */
const REPLACING_UPDATER: unique symbol = Symbol('pyreon.solid-compat.replacingUpdater')

function markReplacing<F extends (...args: never[]) => unknown>(fn: F): F {
  ;(fn as unknown as Record<symbol, boolean>)[REPLACING_UPDATER] = true
  return fn
}

function isReplacingUpdater(value: unknown): boolean {
  return typeof value === 'function' && (value as unknown as Record<symbol, boolean>)[REPLACING_UPDATER] === true
}

export function createStore<T extends object>(
  initialValue: T,
): [T, SetStoreFunction<T>] {
  const ctx = getCurrentCtx()

  return ctx ? instanceSlot(ctx, () => makeStore(initialValue)) : makeStore(initialValue)
}

function makeStore<T extends object>(initialValue: T): [T, SetStoreFunction<T>] {
  const signals = new Map<string, ReturnType<typeof pyreonSignal>>()
  let raw: T = deepClone(initialValue)

  function getByPath(obj: unknown, path: string): unknown {
    if (!path) return obj
    return path.split('.').reduce((o, k) => (o as Record<string, unknown>)?.[k], obj)
  }

  function getSignal(path: string): ReturnType<typeof pyreonSignal> {
    let sig = signals.get(path)
    if (!sig) {
      const value = getByPath(raw, path)
      sig = pyreonSignal(value)
      signals.set(path, sig)
    }
    return sig
  }

  /**
   * Subscriber-aware sweep — remove signals that no longer have any
   * active subscribers (`_s` empty) and no direct updaters (`_d`
   * empty). The next read for a swept path lazily re-creates a fresh
   * signal with the current value, so correctness is preserved for
   * any future read; only the in-memory entry is reclaimed.
   *
   * Gated on `STORE_SIGNAL_SWEEP_THRESHOLD` so the O(N) walk fires
   * at most once per write-after-threshold, NOT on every write.
   * Uses Pyreon's internal `_s` / `_d` subscriber-set fields — same
   * fields `trackSubscriber` populates and effect disposal removes
   * from. A non-empty either means at least one live effect / DOM
   * binding still depends on this signal.
   */
  function sweepUnusedSignals(): void {
    if (signals.size < STORE_SIGNAL_SWEEP_THRESHOLD) return
    for (const [path, sig] of signals) {
      // BOTH subscriber channels are two-tier — the first subscriber
      // lives in an inline slot (`_s1` tracking / `_d1` direct) and only
      // a second promotes to a Set. Reading the Sets alone reports
      // "unused" for the dominant single-subscriber shape and evicts a
      // LIVE signal, so the tier-aware check is owned by
      // `@pyreon/reactivity` rather than re-derived here.
      if (!_hasSubscribers(sig)) {
        // Leak-class C diagnostic — emit per evicted signal entry.
        // A high count after a stable workload = the store has a
        // dynamic key space (dictionaries, pagination, logs) and
        // the sweep is doing its job. Zero count past the threshold
        // = either sweep didn't fire OR every read path still has
        // a tracked subscriber (correctness preserved, no leak).
        if (process.env.NODE_ENV !== 'production')
          _countSink.__pyreon_count__?.('solid-compat.createStore.signalEvicted')
        signals.delete(path)
      }
    }
  }

  function resolveValue(basePath: string): unknown {
    return basePath ? getByPath(raw, basePath) : raw
  }

  function makeProxy(basePath: string): unknown {
    // The target is a stand-in — every read goes through `raw` via
    // `resolveValue` — but it must MATCH the value's array-ness, because a
    // Proxy's invariants are checked against the target rather than against
    // whatever the traps return.
    //
    // With a plain `{}` for an array value, two things broke and neither threw
    // where you would look. `Object.getOwnPropertyDescriptor` forwarded the
    // array's `length` descriptor, which is non-configurable, and a Proxy may
    // only report that for a property the TARGET owns — so
    // `JSON.stringify(store.someArray)` died with "trap reported
    // non-configurability for property 'length'" while `.length`, indexing and
    // `.map()` all worked. And `Array.isArray(proxy)` was false, so anything
    // that DID serialize produced `{"0":"a","1":"b"}` where an array belonged
    // — silently wrong in an SSR blob, a localStorage write or a request body.
    //
    // Matching the target fixes both, and keeps the descriptor forwarding
    // truthful: an array target owns a non-configurable `length` of its own.
    const initial = resolveValue(basePath)
    const target: object = Array.isArray(initial) ? [] : {}
    return new Proxy(target, {
      get(_target, prop) {
        if (typeof prop === 'symbol') {
          // @internal — tests inspect the per-path signal cache via
          // this symbol. Only the root proxy exposes it (basePath ===
          // ''); nested proxies still forward symbol reads to the
          // underlying value.
          if (prop === _STORE_SIGNAL_CACHE && basePath === '') return signals
          return (resolveValue(basePath) as Record<symbol, unknown>)?.[prop]
        }
        const path = basePath ? `${basePath}.${String(prop)}` : String(prop)
        const sig = getSignal(path)
        sig() // track read
        const value = getByPath(raw, path)
        if (value !== null && typeof value === 'object') {
          return makeProxy(path)
        }
        return value
      },
      has(_target, prop) {
        const current = resolveValue(basePath)
        return current !== null && typeof current === 'object' && prop in (current as object)
      },
      ownKeys(_target) {
        // Track the base path so effects re-run when keys change
        if (basePath) getSignal(basePath)()
        else getSignal('__keys__')()
        const current = resolveValue(basePath)
        return current !== null && typeof current === 'object'
          ? Reflect.ownKeys(current as object)
          : []
      },
      getOwnPropertyDescriptor(_target, prop) {
        const current = resolveValue(basePath)
        if (current !== null && typeof current === 'object') {
          const desc = Object.getOwnPropertyDescriptor(current, prop)
          // Truthful forwarding is only safe because the target matches the
          // value's array-ness (see `makeProxy`). A property the target does
          // NOT own must be reported configurable, or the Proxy invariant
          // rejects it — which is what a mismatched target caused.
          if (desc && !Object.getOwnPropertyDescriptor(_target, prop)) {
            desc.configurable = true
          }
          return desc
        }
        return undefined
      },
      set() {
        // oxlint-disable-next-line no-console
        console.warn('[Pyreon] Direct mutation on store is not supported. Use the setter function.')
        return true
      },
    })
  }

  const proxy = makeProxy('') as T

  function updateRaw(newRaw: T) {
    const oldRaw = raw
    raw = newRaw

    // Update all tracked signals whose values changed
    for (const [path, sig] of signals) {
      const oldVal = getByPath(oldRaw, path)
      const newVal = getByPath(newRaw, path)
      if (!Object.is(oldVal, newVal)) {
        sig.set(newVal)
      }
    }

    // Reclaim signals whose subscribers all disposed. Throttled by the
    // SWEEP_THRESHOLD gate so this is amortised over many writes for
    // small stores; large dynamic-key-space stores get periodic
    // reclamation that bounds long-running memory.
    sweepUnusedSignals()
  }

  /**
   * Applies a value at a path, supporting numeric indices (array access)
   * and filter predicates (functions that select matching array items).
   *
   * Prototype-pollution guard: `setStore` takes user-controlled path
   * keys and value objects, so `setStore('__proto__', {…})` or
   * `setStore({ __proto__: {…} })` could mutate `Object.prototype`
   * without the `DANGEROUS_KEYS` filter. Same shape as
   * `@pyreon/reactivity reconcile.ts:34`.
   */
  const DANGEROUS_KEYS: Set<unknown> = new Set([
    '__proto__',
    'constructor',
    'prototype',
  ])
  /** Object.assign equivalent that skips `__proto__` / `constructor` / `prototype`. */
  function safeAssign(target: object, source: unknown): void {
    if (!source || typeof source !== 'object') return
    for (const k of Object.keys(source)) {
      if (DANGEROUS_KEYS.has(k)) continue
      ;(target as Record<string, unknown>)[k] = (source as Record<string, unknown>)[k]
    }
  }

  /**
   * Write `value` (or `value(prev)`) at `target[key]` with Solid's rule: a plain
   * object written over a plain object is SHALLOW-MERGED into it
   * (`setStore('user', { name })` keeps the user's other fields); anything else
   * replaces. `produce` / `reconcile` return the complete next value, so they
   * always replace, and so does a write over JSX. This used to replace unconditionally, silently dropping the
   * fields the update did not name.
   */
  function assignAt(target: Record<string | number, unknown>, key: string | number, value: unknown): void {
    const prev = target[key]
    const next = typeof value === 'function' ? (value as (prev: unknown) => unknown)(prev) : value
    if (
      !isReplacingUpdater(value) &&
      next !== prev &&
      _isPlainRecord(prev) &&
      _isPlainRecord(next)
    ) {
      safeAssign(prev, next)
      return
    }
    // `Object.defineProperty` instead of `target[key] = next` so the write
    // bypasses the prototype chain entirely — even if a setter has been
    // installed on `Object.prototype` for `key`, an OWN data property is
    // installed without invoking it (CodeQL `js/prototype-polluting-assignment`;
    // callers already refuse `__proto__` / `constructor` / `prototype` keys).
    Object.defineProperty(target, key, {
      value: next,
      writable: true,
      enumerable: true,
      configurable: true,
    })
  }

  function applyAtPath(obj: unknown, path: unknown[], value: unknown): void {
    if (path.length === 0) {
      // Apply value to obj itself (top-level update). `safeAssign`
      // instead of `Object.assign` filters `__proto__`-keyed payloads.
      const result = typeof value === 'function' ? (value as (prev: unknown) => unknown)(obj) : value
      // `undefined` / the draft itself: the function mutated the draft in place.
      if (result === undefined || result === obj) return
      if (isReplacingUpdater(value) && result !== null && typeof result === 'object') {
        // produce / reconcile hand back the COMPLETE next state: drop keys it no
        // longer has, so a `delete` inside `produce` is not undone by a merge.
        for (const k of Object.keys(obj as object)) {
          if (!Object.hasOwn(result, k)) delete (obj as Record<string, unknown>)[k]
        }
      }
      safeAssign(obj as object, result)
      return
    }

    const [head, ...rest] = path

    if (typeof head === 'function') {
      // Filter predicate: apply to all matching items in an array
      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) {
          if ((head as (item: unknown, index: number) => boolean)(obj[i], i)) {
            if (rest.length === 0) {
              assignAt(obj as unknown as Record<number, unknown>, i, value)
            } else {
              applyAtPath(obj[i], rest, value)
            }
          }
        }
      }
      return
    }

    const key = head as string | number
    // Refuse a dangerous string-keyed write at any depth — pollution
    // through `setStore(['foo', '__proto__'], …)` is the same hazard
    // as the top-level form. Inline `===` checks (not the
    // `DANGEROUS_KEYS.has(key)` Set lookup used by `safeAssign`) so
    // CodeQL's taint-tracking recognises the guard. The `typeof key
    // === 'string'` outer check is dropped — literal-string `===`
    // against a `string | number` key is already type-safe (a number
    // can never equal a string).
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return

    if (rest.length === 0) {
      assignAt(obj as Record<string | number, unknown>, key, value)
    } else {
      // Recurse into nested object
      applyAtPath((obj as Record<string | number, unknown>)[key], rest, value)
    }
  }

  const setStore: SetStoreFunction<T> = (...args: unknown[]) => {
    if (args.length === 1) {
      // Whole-state forms, as in Solid: `setStore({ x: 1 })` merges,
      // `setStore(s => ({ ...s, x: 1 }))` merges what the function returns,
      // `setStore(produce(...))` / `setStore(reconcile(...))` replace, and the
      // compat-only `setStore(s => { s.x = 1 })` keeps its draft mutation.
      // Only the mutate-in-place function form used to work: an object was a
      // no-op and a returned value was discarded.
      const draft = deepClone(raw)
      applyAtPath(draft, [], args[0])
      updateRaw(draft)
    } else if (args.length >= 2) {
      // Path form with support for numeric indices and filter predicates
      const value = args[args.length - 1]
      const pathArgs = args.slice(0, -1)
      const draft = deepClone(raw)
      applyAtPath(draft, pathArgs, value)
      updateRaw(draft)
    }
  }

  return [proxy, setStore]
}

/**
 * Solid-compatible `reconcile` — replaces the entire store state with the given value.
 * Used with setStore: `setStore(reconcile(newData))`
 */
export function reconcile<T extends object>(value: T): (state: T) => T {
  return markReplacing(() => value)
}

/**
 * Solid-compatible `unwrap` — returns a deep clone of the store's raw data,
 * stripping the reactive proxy.
 */
export function unwrap<T>(value: T): T {
  return deepClone(value)
}

/**
 * Solid-compatible `produce` — creates an Immer-like updater function for stores.
 * Returns a function that clones the state, applies mutations, and returns the result.
 */
export function produce<T extends object>(fn: (state: T) => void): (state: T) => T {
  return markReplacing((state: T) => {
    const draft = deepClone(state)
    fn(draft)
    return draft
  })
}

// ─── startTransition / useTransition ────────────────────────────────────────

/** The requests of the running transition, from its start until the updates it asked for have run. */
let _transition: Promise<void>[] | null = null

/**
 * Solid-compatible `startTransition`: runs a function as a transition.
 * Pyreon has no concurrent rendering, so it runs at once. A resource that it
 * makes ask again keeps its old value on the page: no `<Suspense>` shows its
 * fallback. The promise is for the end of these requests.
 */
export async function startTransition(fn: () => void): Promise<void> {
  if (_requestOwner()) return fn()
  const requests = (_transition ??= [])
  try {
    fn()
  } finally {
    // Later than `fn`: what an event handler sets takes effect when it ends.
    await Promise.resolve()
    if (_transition === requests) _transition = null
  }
  await Promise.all(requests)
}

export type Transition = [Accessor<boolean>, (fn: () => void) => Promise<void>]

/**
 * Solid-compatible `useTransition`: returns `[isPending, startTransition]`.
 * In Pyreon, transitions are not deferred: isPending is always false.
 */
export function useTransition(): Transition {
  return [() => false, startTransition]
}

// ─── observable / from (interop) ────────────────────────────────────────────

declare global {
  interface SymbolConstructor {
    /** What rxjs and others look for. Its types declare it the same way. */
    readonly observable: symbol
  }
}

export type ObservableObserver<T> =
  | ((value: T) => void)
  | {
      next?: (value: T) => void
      error?: (error: unknown) => void
      complete?: (value: boolean) => void
    }

export interface Observable<T> {
  subscribe(observer: ObservableObserver<T>): { unsubscribe: () => void }
  [Symbol.observable](): Observable<T>
}

/**
 * Solid-compatible `observable`: gives the values of a signal to code that takes
 * an observable, such as rxjs. A subscription ends with `unsubscribe()`, and
 * with the component, effect or root that made it. A server emits nothing.
 */
export function observable<T>(input: Accessor<T>): Observable<T> {
  const self = {
    subscribe(observer: ObservableObserver<T>) {
      if (!(observer instanceof Object)) {
        throw new TypeError(
          '[Pyreon] observable(…).subscribe() takes a function, or an object with a `next` function.',
        )
      }
      const handler = typeof observer === 'function' ? observer : observer.next?.bind(observer)
      if (!handler) return { unsubscribe() {} }

      const start = () => {
        const unsubscribe = createRoot((dispose) => {
          createEffect(() => {
            const value = input()
            runUntracked(() => handler(value))
          })

          return dispose
        })
        runAtEnd(unsubscribe)

        return { unsubscribe }
      }
      const ctx = getCurrentCtx()

      return ctx ? instanceSlot(ctx, start) : start()
    },
    [Symbol.observable ?? '@@observable']: () => self,
  } as Observable<T>

  return self
}

type Producer<T> =
  | ((set: (value: T | ((prev: T) => T)) => NoInfer<T>) => () => void)
  | { subscribe: (next: (value: T) => void) => (() => void) | { unsubscribe: () => void } }

/**
 * Solid-compatible `from`: a signal with the values of an observable, a store
 * with `subscribe()`, or a function that gets the setter and returns its end.
 */
export function from<T>(producer: Producer<T>, initialValue: T): Accessor<T>
export function from<T>(producer: Producer<T | undefined>): Accessor<T | undefined>
export function from<T>(producer: Producer<T | undefined>, initialValue?: T): Accessor<T | undefined> {
  const start = () => {
    const [value, setValue] = makeSignal(initialValue, { equals: false })
    if ('subscribe' in producer) {
      const subscription = producer.subscribe((next) => setValue(() => next))
      runAtEnd('unsubscribe' in subscription ? () => subscription.unsubscribe() : subscription)
    } else runAtEnd(producer(setValue))

    return value
  }
  const ctx = getCurrentCtx()
  // On a server the body runs once, and a root in it can own the subscription.
  if (!ctx || _requestOwner()) return start()

  // Once per component: every run of the body used to subscribe again, and the
  // values a producer sends at once asked for the next run.
  return instanceSlot(ctx, () => {
    const value = start()
    rerenderOn(ctx, value)

    return value
  })
}

// ─── mapArray / indexArray ───────────────────────────────────────────────────

interface MappedRow<L, U> extends Row<L> {
  value: U
  dispose: () => void
}

interface MapOptions<U> {
  /** Makes the one entry of an empty list. */
  fallback?: Accessor<U> | undefined
}

/**
 * The entries of a list. Each is made once, in a root of its own that ends when
 * its row leaves the list. A row belongs to its item and `live` is its place,
 * or with `byPlace` the other way round.
 */
function mapRows<T, L, U>(
  list: Accessor<List<T>>,
  byPlace: boolean,
  make: (key: unknown, live: Accessor<L>) => U,
  fallback: Accessor<U> | undefined,
): Accessor<U[]> {
  let rows: MappedRow<L, U>[] = []
  const update = (items: readonly T[]): U[] => {
    const none = items.length === 0 ? fallback : undefined
    const places = [...items.keys()]
    // A new object is a key that no row has.
    const [keys, lives] = none ? [[{}], []] : byPlace ? [places, items] : [items, places]
    const matched = matchRows(rows, keys, lives as readonly L[], (row) =>
      createRoot((dispose): MappedRow<L, U> => ({
        ...row,
        dispose,
        value: none ? none() : make(row.key, () => row.live()),
      })),
    )
    for (const row of matched.gone) row.dispose()
    rows = matched.rows

    return rows.map(({ value }) => value)
  }
  const end = () => {
    for (const row of rows.splice(0)) row.dispose()
  }
  const ctx = getCurrentCtx()
  if (ctx) {
    const idx = getHookIndex()
    if (idx >= ctx.hooks.length) {
      ctx.hooks[idx] = end
      ctx.unmountCallbacks.push(end)
    }
  } else runAtEnd(end)

  return createMemo(() => {
    const items = list() || []

    return runUntracked(() => update(items))
  })
}

/**
 * Solid-compatible `mapArray`: an item is mapped once and keeps its entry while
 * it is in the list. The item is a value, its place an accessor. What `mapFn`
 * makes ends when the item leaves the list.
 */
export function mapArray<T, U>(
  list: Accessor<List<T>>,
  mapFn: (item: T, index: Accessor<number>) => U,
  options?: MapOptions<U>,
): Accessor<U[]> {
  return mapRows<T, number, U>(list, false, (item, index) => mapFn(item as T, index), options?.fallback)
}

/**
 * Solid-compatible `indexArray`: a place in the list keeps its entry while the
 * list is long enough. The place is a value, the item an accessor.
 *
 * In Solid `mapFn` runs once for a place, as its compiler keeps `{item()}` in
 * JSX live. Here an entry that reads `item()` itself, and not in an effect, a
 * memo or a callback, is made again when that item changes.
 */
export function indexArray<T, U>(
  list: Accessor<List<T>>,
  mapFn: (item: Accessor<T>, index: number) => U,
  options?: MapOptions<U>,
): Accessor<U[]> {
  const fallback = options?.fallback
  const entries = mapRows<T, T, Accessor<U>>(
    list,
    true,
    (at, item) => createMemo(() => mapFn(item, at as number)),
    fallback && (() => fallback),
  )

  return createMemo(() => entries().map((entry) => entry()))
}

// ─── createUniqueId ─────────────────────────────────────────────────────────

let _uniqueIdCounter = 0

/**
 * Solid-compatible `createUniqueId` — returns a unique string identifier.
 */
export function createUniqueId(): string {
  return `solid-${(_uniqueIdCounter++).toString(36)}`
}

// ─── DEV ────────────────────────────────────────────────────────────────────

/**
 * Solid-compatible `DEV` — an object in dev mode, `undefined` in production.
 * Used for conditional dev-only code: `if (DEV) { ... }`
 */
export const DEV = process.env.NODE_ENV !== 'production' ? {} : undefined

// ─── catchError ─────────────────────────────────────────────────────────────

/**
 * Solid-compatible `catchError` — wraps a function and catches synchronous errors.
 */
export function catchError<T>(
  tryFn: () => T,
  onError: (err: Error) => void,
): T | undefined {
  try {
    return tryFn()
  } catch (e) {
    onError(e instanceof Error ? e : new Error(String(e)))
    return undefined
  }
}

// ─── createDeferred ─────────────────────────────────────────────────────────

/**
 * Solid-compatible `createDeferred` — creates a memo that updates on next idle frame.
 * In Pyreon there is no concurrent scheduling, so this behaves the same as `createMemo`.
 */
export function createDeferred<T>(fn: () => T): () => T {
  return _requestOwner() ? () => runUntracked(fn) : createMemo(fn)
}

// ─── createReaction ─────────────────────────────────────────────────────────

/**
 * Solid-compatible `createReaction`: `track(fn)` follows what `fn` reads, and
 * `onInvalidate` is called once when some of it changes. To hear of the next
 * change, track again.
 */
export function createReaction(onInvalidate: () => void): (tracking: () => void) => void {
  const make = () => {
    let stop = () => {}
    runAtEnd(() => stop())

    return (tracking: () => void): void => {
      stop()
      stop = createRoot((dispose) => {
        let isTracked = false
        createEffect(() => {
          if (!isTracked) tracking()
          else {
            dispose()
            runUntracked(onInvalidate)
          }
          isTracked = true
        })

        return dispose
      })
    }
  }
  // Nothing reacts during a server render; `tracking` still runs, as in Solid.
  if (_requestOwner()) return (tracking) => runUntracked(tracking)
  const ctx = getCurrentCtx()
  if (!ctx) return make()
  const track = instanceSlot(ctx, make)

  return (tracking) => {
    // The body runs again at each render, and in Solid once.
    const body = getCurrentCtx()
    if (body) instanceSlot(body, () => track(tracking))
    else track(tracking)
  }
}

// ─── Dynamic, createDynamic, createComponent ─────────────────────────────────

export type DynamicProps<T extends ValidComponent, P = ComponentProps<T>> = { [Name in keyof P]: P[Name] } & {
  component: T | undefined
}

const make = (type: ValidComponent | undefined, props: object): VNodeChild =>
  type ? jsx(type as string | ComponentFn, props as Props) : null

/** Solid's `createComponent`: a component with its props, without JSX. */
export function createComponent<P extends object>(component: Component<P>, props: P): VNodeChild {
  return make(component, props)
}

/**
 * Solid's `<Dynamic>`: a component or an element that is chosen while the page
 * runs, with the other props. Nothing is shown while `component` is nothing.
 */
export function Dynamic<T extends ValidComponent>(props: DynamicProps<T>): VNodeChild {
  const { component, ...rest } = props

  return make(component, rest)
}

/** Follows also what `component` reads outside of the component around it. */
function Chosen(props: { component: Accessor<ValidComponent | undefined>; props: object }): VNodeChild {
  const component = createMemo(() => props.component())
  const ctx = getCurrentCtx()
  if (ctx) instanceSlot(ctx, () => rerenderOn(ctx, component))

  return make(component(), props.props)
}

/** Solid's `createDynamic`: `<Dynamic>` for a function that returns the component. */
export function createDynamic<T extends ValidComponent>(
  component: Accessor<T | undefined>,
  props: ComponentProps<T>,
): VNodeChild {
  return jsx(Chosen, { component, props })
}

// ─── render / hydrate (solid-js/web entry points) ────────────────────────────

/** A DOM node a Solid app can mount into. */
export type MountableElement = Element

/**
 * Solid-compatible `render` (from `solid-js/web`) — mounts an app into a DOM
 * element and returns a dispose function.
 *
 * Solid's signature is `render(code: () => JSX.Element, element): () => void`.
 * The `code` thunk is passed directly to Pyreon's `mount` — `VNodeChild`
 * includes the accessor form `() => VNodeChildAtom`, so the thunk is a valid
 * reactive root child (it re-evaluates on signal change). `mount` returns its
 * own unmount/dispose function, which is returned verbatim — calling it
 * removes everything and disposes effects, matching Solid's contract.
 *
 * @example
 * import { render } from "solid-js/web" // aliased to @pyreon/solid-compat
 * import { createSignal } from "solid-js"
 *
 * function Counter() {
 *   const [n, setN] = createSignal(0)
 *   return <button onClick={() => setN(n() + 1)}>{n()}</button>
 * }
 *
 * const dispose = render(() => <Counter />, document.getElementById("app")!)
 * // later: dispose() — unmounts and cleans up
 */
export function render(code: () => VNodeChild, element: MountableElement): () => void {
  return pyreonMount(code as VNodeChildAccessor, element)
}

/**
 * Solid-compatible `hydrate` (from `solid-js/web`) — hydrates server-rendered
 * markup in `element` and returns a dispose function.
 *
 * Solid's signature is `hydrate(code: () => JSX.Element, element): () => void`.
 * Maps onto `@pyreon/runtime-dom`'s `hydrateRoot(container, vnode)`, which
 * itself returns a dispose function (returned verbatim here, matching Solid's
 * contract). As with `render`, the `code` thunk is a valid reactive root child.
 *
 * @example
 * import { hydrate } from "solid-js/web" // aliased to @pyreon/solid-compat
 *
 * // Server emitted #app's HTML; reuse the DOM instead of re-creating it:
 * const dispose = hydrate(() => <App />, document.getElementById("app")!)
 */
export function hydrate(code: () => VNodeChild, element: MountableElement): () => void {
  return hydrateRoot(element, code as VNodeChildAccessor)
}

// ─── Re-exports from @pyreon/core ──────────────────────────────────────────────

export {
  For,
  type ForProps,
  Index,
  type IndexProps,
  Match,
  type MatchProps,
  Show,
  type ShowProps,
  Switch,
} from './control-flow'
export type { JSX } from './jsx-types'
export { Portal, type PortalProps } from './portal'
export { ErrorBoundary, Suspense }

/**
 * Solid's `<SuspenseList>` (#4366): it was not provided, so code importing it
 * from `solid-js` failed under `compat: 'solid'`. Its children render, and
 * each `<Suspense>` inside shows its fallback until its own data arrives.
 * The COORDINATION Solid adds (`revealOrder` forwards / backwards / together,
 * `tail` collapsed / hidden) is not implemented, so in development a list that
 * asks for it warns once.
 */
export function SuspenseList(props: {
  revealOrder?: 'forwards' | 'backwards' | 'together' | undefined
  tail?: 'collapsed' | 'hidden' | undefined
  children?: VNodeChild
}): VNodeChild {
  if (
    process.env.NODE_ENV !== 'production' &&
    (props.revealOrder !== undefined || props.tail !== undefined)
  ) {
    console.warn(
      '[Pyreon] <SuspenseList revealOrder / tail> is not coordinated in @pyreon/solid-compat: each <Suspense> inside reveals as soon as its own data arrives. Drop the props, or order the reveal yourself with nested <Suspense> boundaries.',
    )
  }
  return props.children ?? null
}
