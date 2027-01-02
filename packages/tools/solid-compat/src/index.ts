/**
 * `@pyreon/solid-compat`: the API of Solid 1 on Pyreon.
 *
 * A component runs once. What an expression in JSX reads updates the place where it stands: the build makes a function of it
 * (`compat: 'solid'` of `@pyreon/vite-plugin`), see `element.ts`.
 *
 * `solid-js`, `solid-js/web` and `solid-js/store` all lead here.
 */
import {
  type ComponentFn,
  type Context as CoreContext,
  createContext as coreCreateContext,
  ErrorBoundary as CoreErrorBoundary,
  h,
  type LazyComponent,
  lazy as coreLazy,
  type Props,
  provide,
  Suspense,
  useContext as coreUseContext,
  type VNode,
  type VNodeChild,
  type VNodeChildAtom,
} from '@pyreon/core'
import { _takesUpdateErrors, ErrorBoundaryContext } from '@pyreon/core/internal'
import { batch, computed, createSelector as coreCreateSelector, effect, runUntracked, signal } from '@pyreon/reactivity'
import { _hasSubscribers, _requestOwner, _t } from '@pyreon/reactivity/internal'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { _spread } from './compiled'
import { takesWhole, toCompatComponent } from './element'
import { jsx } from './jsx-runtime'
import type { JSX } from './jsx-types'
import { childrenOf, createRoot, derived, ofLayer, runAtEnd, runInPart, runOwned } from './owner'
import { type Accessor, createEffect, createMemo, createSignal, type EffectOptions, onCleanup } from './primitives'
import { splitProps } from './props'
import { counted } from './reads'
import { type List, matchLiveRows, readLive, type Row, trackAll } from './rows'

// ─── Types ───────────────────────────────────────────────────────────────────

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
  if (_requestOwner()) return counted((key: U) => runUntracked(() => answer(key, source())))
  const value = computed(source)
  const is = matches ? selectBy(value, matches) : (coreCreateSelector(value) as unknown as (key: U) => boolean)

  // Who does not follow the answer gets it from the value, as effects may not have run yet.
  return counted((key: U) => (_t.e ? is(key) : answer(key, value())))
}

function selectBy<T, U>(source: () => T, matches: (key: U, value: T) => boolean): (key: U) => boolean {
  const answers = new Map<U, ReturnType<typeof signal<boolean>>>()
  let value!: T
  /** Drops the keys that nobody reads any more when there are this many. */
  let sweepAt = 512
  const sweep = () => {
    for (const [key, answer] of answers) if (!_hasSubscribers(answer)) answers.delete(key)
    sweepAt = answers.size * 2 + 512
  }
  effect(() => {
    value = source()
    runUntracked(() => {
      sweep()
      batch(() => {
        for (const [key, answer] of answers) answer.set(matches(key, value))
      })
    })
  })

  return (key) => {
    let answer = answers.get(key)
    if (!answer) {
      if (answers.size >= sweepAt) sweep()
      answer = signal(matches(key, value))
      answers.set(key, answer)
    }

    return answer()
  }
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
  const Lazy = coreLazy<P>(() => {
    // A loader that throws rejects, for `preload()` too.
    chunk = (async () => loader())()
    given = null

    return chunk.then((module) => ({ default: takesWhole(module.default) }))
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

  return Object.assign(ofLayer(Lazy), { preload })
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
  const context = coreCreateContext(defaultValue)
  const Provider: ContextProviderComponent<T> = (props) => {
    provide(context, props.value)

    return childrenOf(props)
  }

  return { ...context, Provider: ofLayer(Provider) }
}

/** The nearest value of a context of this package or of `@pyreon/core`, or its default when there is none. */
export function useContext<T>(context: CoreContext<T>): T {
  const value = coreUseContext(context)

  return value === undefined ? context.defaultValue : value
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

      const unsubscribe = createRoot((dispose) => {
        createEffect(() => {
          const value = input()
          runUntracked(() => handler(value))
        })

        return dispose
      })
      runAtEnd(unsubscribe)

      return { unsubscribe }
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
  const [value, setValue] = createSignal(initialValue, { equals: false })
  if ('subscribe' in producer) {
    const subscription = producer.subscribe((next) => setValue(() => next))
    onCleanup('unsubscribe' in subscription ? () => subscription.unsubscribe() : subscription)
  } else onCleanup(producer(setValue))

  return value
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
    const create = (row: Row<L>): MappedRow<L, U> =>
      createRoot((dispose) => ({ ...row, dispose, value: none ? none() : make(row.key, readLive(row)) }))
    rows = matchLiveRows(rows, keys, lives as readonly L[], create, (row) => row.dispose())

    return rows.map(({ value }) => value)
  }
  runAtEnd(() => {
    for (const row of rows.splice(0)) row.dispose()
  })

  return derived(() => {
    const items = list() || []
    trackAll(items)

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
 */
export function indexArray<T, U>(
  list: Accessor<List<T>>,
  mapFn: (item: Accessor<T>, index: number) => U,
  options?: MapOptions<U>,
): Accessor<U[]> {
  return mapRows<T, T, U>(list, true, (at, item) => mapFn(item, at as number), options?.fallback)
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
 * Solid's `catchError`: `onError` gets what `fn` throws, now and later in the effects and memos that it makes. An error that
 * `onError` throws goes on to who is around.
 */
export function catchError<T>(fn: () => T, onError: (error: Error) => void): T | undefined {
  const outer = coreUseContext(ErrorBoundaryContext)
  const take = (thrown: unknown): void => onError(thrown instanceof Error ? thrown : new Error(String(thrown)))
  const now = (): T | undefined => {
    try {
      return fn()
    } catch (error) {
      return void take(error)
    }
  }
  // Nothing runs later on a server.
  if (_requestOwner()) return now()

  return runInPart(() => {
    provide(ErrorBoundaryContext, (thrown) => {
      try {
        take(thrown)
      } catch (error) {
        if (!outer?.(error)) throw error
      }

      return true
    })
    _takesUpdateErrors()

    return now()
  })
}

/** What `<ErrorBoundary>` shows instead of its children when one of them fails. */
type ErrorFallback = VNodeChild | ((error: any, reset: () => void) => VNodeChild)

/** Solid's `<ErrorBoundary>`: `fallback` is content, or a function that gets the error and what tries the children again. */
export function ErrorBoundary(props: ParentProps<{ fallback: ErrorFallback }>): VNodeChild {
  const fallback = (error: unknown, reset: () => void): VNodeChildAtom => {
    const shown = props.fallback

    return (typeof shown === 'function' && shown.length > 0 ? shown(error, reset) : shown) as VNodeChildAtom
  }

  // A function: the boundary calls it, so an error in the expression between its tags is one of it too.
  return h(CoreErrorBoundary, { fallback, children: childrenOf(props) })
}

// ─── createDeferred ─────────────────────────────────────────────────────────

/**
 * Solid-compatible `createDeferred` — creates a memo that updates on next idle frame.
 * In Pyreon there is no concurrent scheduling, so this behaves the same as `createMemo`.
 */
export function createDeferred<T>(fn: () => T): () => T {
  return _requestOwner() ? derived(fn) : createMemo(fn)
}

// ─── createReaction ─────────────────────────────────────────────────────────

/**
 * Solid-compatible `createReaction`: `track(fn)` follows what `fn` reads, and
 * `onInvalidate` is called once when some of it changes. To hear of the next
 * change, track again.
 */
export function createReaction(onInvalidate: () => void): (tracking: () => void) => void {
  // Nothing reacts during a server render; `tracking` still runs, as in Solid.
  if (_requestOwner()) return (tracking) => runUntracked(tracking)
  let stop = () => {}
  runAtEnd(() => stop())

  return (tracking) => {
    stop()
    stop = createRoot((dispose) => {
      let isTracked = false
      const follow = effect(() => {
        if (!isTracked) tracking()
        else {
          dispose()
          runUntracked(onInvalidate)
        }
        isTracked = true
      })

      return () => {
        follow.dispose()
        dispose()
      }
    })
  }
}

// ─── Dynamic, createDynamic, createComponent ─────────────────────────────────

export type DynamicProps<T extends ValidComponent, P = ComponentProps<T>> = { [Name in keyof P]: P[Name] } & {
  component: T | undefined
}

/** The props stay live, so they go on as a spread. */
const make = (type: ValidComponent | undefined, props: object): VNodeChild =>
  type ? jsx(type as string | ComponentFn, { _spread0: _spread(() => props as Props) }) : null

/** Solid's `createComponent`: a component with its props, without JSX. */
export function createComponent<P extends object>(component: Component<P>, props: P): VNodeChild {
  return make(component, props)
}

/**
 * Solid's `<Dynamic>`: a component or an element that is chosen while the page
 * runs, with the other props. Nothing is shown while `component` is nothing.
 */
export function Dynamic<T extends ValidComponent>(props: DynamicProps<T>): VNodeChild {
  const [, others] = splitProps(props, ['component'])

  return createDynamic(() => props.component, others as ComponentProps<T>)
}

/** Solid's `createDynamic`: `<Dynamic>` for a function that returns the component. */
export function createDynamic<T extends ValidComponent>(
  component: Accessor<T | undefined>,
  props: ComponentProps<T>,
): VNodeChild {
  const chosen = createMemo(component)

  return () => make(chosen(), props) as VNodeChildAtom
}

// ─── render / hydrate (solid-js/web entry points) ────────────────────────────

/** A DOM node a Solid app can mount into. */
export type MountableElement = Element

/** The code is the body of the outermost component, so it runs once. */
const root = (code: () => VNodeChild): VNode => h(toCompatComponent(code), null)

/** Solid leaves the element empty, also when something else came into it. */
const emptying = (element: MountableElement, end: () => void) => (): void => {
  end()
  element.textContent = ''
}

/**
 * Solid's `render` of `solid-js/web`: puts what `code` makes into a DOM element. Returns the function that takes it out.
 *
 * @example
 * const dispose = render(() => <Counter />, document.getElementById("app")!)
 */
export function render(code: () => VNodeChild, element: MountableElement): () => void {
  return emptying(element, runOwned(null, () => mount(root(code), element)))
}

/**
 * Solid's `hydrate` of `solid-js/web`: takes over the page that a server sent in `element`, with its nodes. Returns the function
 * that takes it out.
 */
export function hydrate(code: () => VNodeChild, element: MountableElement): () => void {
  return emptying(element, runOwned(null, () => hydrateRoot(element, root(code))))
}

// ─── The parts of the layer ─────────────────────────────────────────────────

export { batch, runUntracked as untrack } from '@pyreon/reactivity'
export { children, type ChildrenReturn, type ResolvedChildren } from './children'
export { type AccessorArray, on, type OnEffectFunction, type OnOptions } from './on'
export { createRoot, getOwner, type Owner, runWithOwner } from './owner'
export {
  type Accessor,
  createComputed,
  createEffect,
  createMemo,
  createRenderEffect,
  createSignal,
  type CreateSignalOptions,
  type EffectFunction,
  type EffectOptions,
  equalFn,
  getListener,
  type MemoOptions,
  onCleanup,
  onMount,
  type Setter,
  type Signal,
  type SignalGetter,
  type SignalOptions,
  type SignalSetter,
} from './primitives'
export { $PROXY, mergeProps, type MergeProps, splitProps, type SplitProps } from './props'
export {
  createResource,
  type InitializedResource,
  type InitializedResourceReturn,
  type Resource,
  type ResourceActions,
  type ResourceFetcher,
  type ResourceFetcherInfo,
  type ResourceOptions,
  type ResourceReturn,
  type ResourceSource,
  type ResourceState,
  startTransition,
  type Transition,
  useTransition,
} from './resource'
export { $TRACK } from './rows'
export { createStore, produce, reconcile, type ReconcileOptions, type SetStoreFunction, unwrap } from './store'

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
export { Suspense }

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
