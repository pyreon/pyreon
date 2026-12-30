/**
 * What the React and the Preact layer share on top of the compat instances:
 * the hooks, context, `memo` and element creation. Both layers follow React's
 * rules where the two libraries differ.
 */
import type { ComponentFn, Context, Props, VNode, VNodeChild } from '@pyreon/core'
import {
  createContext as coreContext,
  h as coreElement,
  provide,
  reportError,
  SuspenseBoundaryContext,
  useContext as coreUseContext,
} from '@pyreon/core'
import { _hooksOfRun, _isAppChild, type HostVNode, isNativeCompat, shallowEqualProps } from '@pyreon/core/compat'
import { _createVNode, _isFlowControl, _isVNode, _takesUpdateErrors, ErrorBoundaryContext } from '@pyreon/core/internal'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { hostVNode } from './compat-dom'
import {
  ANSWER,
  compatComponent,
  type CompatEffect,
  type CompatInstance,
  type CompatState,
  endEffect,
  INSERTION,
  LAYOUT,
  PASSIVE,
} from './compat-instance'
import { rootKids } from './compat-kind'
import { endRun, keep, type Keeper } from './compat-run'
import type {
  ComponentType,
  DependencyList,
  ForwardedRef,
  NamedComponent,
  PropsWithoutRef,
  ReactElement,
  RefAttributes,
  RefCallback,
} from './compat-types'
import { noop } from './mount'
import { suspenseAttachOf } from './suspense-boundary'

// ─── The instance that renders ───────────────────────────────────────────────

let current: CompatInstance | null = null
let index = 0
/** How many promises `use` got in this run. */
let promises = 0

export function getCurrentInstance(): CompatInstance | null {
  return current
}

export function getHookIndex(): number {
  return index++
}

/** A hook of the layer is called: from here on the component follows the layer's rule, not Pyreon's. */
export function noteHook(): CompatInstance | null {
  if (current) current.given = false

  return current
}

/** The component whose body runs now. A hook has no other place to keep its value. */
export function requireInstance(): CompatInstance {
  const x = noteHook()
  if (!x) throw new Error('[Pyreon] Hook called outside of a component render')

  return x
}

/** This render shows what the last one showed: its body and the hooks in it are skipped. */
export function keepLast<T extends VNodeChild>(x: CompatInstance, shown: T): T {
  index = x.hooks.length
  x.kept = true

  return shown
}

/** React stops a body that sets state every time it runs. */
export function tooOften(): never {
  throw new Error('[Pyreon] Too many re-renders. Set state in a body only when its value changes.')
}

/**
 * On a server: a state that the last run set starts a new one, which asks its own promises. No layer shows the answer for an
 * earlier state, so a body that sets one each time it has its answer is stopped after 50, as in a browser.
 */
function startAfresh(x: CompatInstance): void {
  if (x.asks && x.asked.length) {
    if (x.pass++ === 50) tooOften()
    x.asks = []
  }
  x.asked = []
}

/** Run a component body with its hooks bound to `x`. */
export function renderBody(type: Function, x: CompatInstance, props: Props): VNodeChild {
  const outer = current
  const outerIndex = index
  const outerPromises = promises
  const first = x.hooks.length === 0
  current = x
  index = promises = 0
  if (process.env.NODE_ENV !== 'production') x.type = type
  try {
    const out = (type as ComponentFn)(props)
    if (process.env.NODE_ENV !== 'production' && !first && index !== x.hooks.length) {
      console.error(
        `[Pyreon] Hook count changed between renders (expected ${x.hooks.length}, got ${index}). ` +
          `This usually means a hook is called conditionally. Hooks must be called in the same order every render.`,
      )
    }

    return out
  } finally {
    current = outer
    index = outerIndex
    promises = outerPromises
  }
}

// ─── Elements ────────────────────────────────────────────────────────────────

/** The key of a class component's body, on its prototype: only an app with classes carries that code. */
export const CLASS_BODY: unique symbol = Symbol('pyreon.class')

const wrappers = new WeakMap<Function, ComponentFn>()
/** The wrappers for what the framework mounts itself. */
const givens = new WeakMap<Function, ComponentFn>()

/**
 * The component the renderer mounts for a component of the layer. A server runs
 * a body that sets state again, at most `reruns` times: then `stop` is
 * called, or the last run counts.
 *
 * `given`: the framework mounts it (a page, a `lazy()` chunk, a slot), not JSX
 * of the app. Without a hook of the layer such a component runs once, but not one that stands for a value (`_isAppChild`).
 */
export function wrapComponent(type: Function, reruns = 24, stop?: () => void, given = false): ComponentFn {
  const cache = given ? givens : wrappers
  let wrapped = cache.get(type)
  if (!wrapped) {
    const classBody: Function | undefined = type.prototype?.[CLASS_BODY]?.(type)
    const body = classBody ?? type
    wrapped = compatComponent((x, props) => {
      for (let again = 0; ; again++) {
        const out = renderBody(body, x, props)
        // A server answers once: a state set by the body has to be in this
        // answer, so the body runs again until it sets none.
        if (!_requestOwner() || !x.asked.length) return out
        if (again === reruns) {
          stop?.()

          return out
        }
        startAfresh(x)
        x.self = true
      }
    }, given && !classBody && !_isAppChild(type))
    // For error reports and the devtools.
    Object.defineProperty(wrapped, 'name', { value: nameOf(type, '') })
    cache.set(type, wrapped)
    // A wrapper that comes back (a `lazy()` given to a route) is not wrapped again.
    wrappers.set(wrapped, wrapped)
    givens.set(wrapped, wrapped)
  }

  return wrapped
}

type Children = VNodeChild | VNodeChild[]
export type Wrap = (type: Function) => ComponentFn

/** `jsx()` of a layer; `wrap` is its {@link wrapComponent}, `host` its {@link hostVNode}. */
export function compatElement(
  wrap: Wrap,
  type: string | Function | symbol,
  props: Props & { children?: Children },
  key: string | number | null | undefined,
  host: HostVNode['_host'] = hostVNode,
): HostVNode {
  if (typeof type === 'function') {
    // Native Pyreon components (RouterView, QueryClientProvider, etc.) skip
    // compat wrapping: they manage their own reactivity via signals and Pyreon's
    // lifecycle, and `provide()`, `onMount()` and `onUnmount()` in their setup
    // body need Pyreon's render context, not this layer's.
    if (isNativeCompat(type)) {
      // React and Preact take a `<Suspense>` without a fallback; core warns when it is `undefined`, in development.
      if (process.env.NODE_ENV !== 'production' && props.fallback === undefined && suspenseAttachOf(type)) {
        props = { ...props, fallback: null }
      }

      return coreElement(type as ComponentFn, key == null ? props : { ...props, key })
    }

    return _createVNode(wrap(type), props, [], key ?? null)
  }

  // A DOM element or a Fragment: children go in vnode.children, as written.
  // Nested lists stay lists, because a child's identity depends on its list.
  const { children } = props

  const kids = children === undefined ? [] : rootKids(children as VNodeChild)
  const vnode: HostVNode = _createVNode(type, props, kids, key ?? null)
  if (typeof type === 'string') vnode._host = host

  return vnode
}

/** The arguments of `createElement(type, props, ...children)` as `jsx` takes them. */
export function elementArgs(
  props: Props | null | undefined,
  children: VNodeChild[],
): [props: Props & { children?: Children }, key: string | number | null] {
  const { key, ...rest } = (props ?? {}) as Props & { key?: string | number | null }
  if (children.length > 0) rest.children = children.length === 1 ? children[0] : children

  return [rest, key ?? null]
}

/**
 * `cloneElement`: the element with more props, and with other children if some are given.
 * What is not an element (a text, data) is returned as it is.
 */
export function cloneElement<P>(
  element: ReactElement<P>,
  props?: (Partial<P> & { key?: string | number | null; ref?: unknown }) | null,
  ...children: VNodeChild[]
): ReactElement<P>
export function cloneElement(
  element: VNode,
  props?: Props | null,
  ...children: VNodeChild[]
): VNode {
  if (!_isVNode(element)) return element
  const [given, key] = elementArgs(props, children)
  const merged: Props = { ...element.props, ...given }
  const next: VNode = { ...element, props: merged, key: key ?? element.key }
  if (typeof element.type !== 'function' && 'children' in merged) next.children = rootKids(merged.children as VNodeChild)

  return next
}

// ─── State ───────────────────────────────────────────────────────────────────

const basicReducer = (state: unknown, action: unknown): unknown =>
  typeof action === 'function' ? action(state) : action

/** A new state, or a function that makes it from the last one. */
type Next<T> = T | ((prev: T) => T)
type StatePair<T> = [T, (v: Next<T>) => void]

/** `useState`: `[value, setter]`. The setter asks for a render when the value changes. */
export function useState<T = undefined>(): StatePair<T | undefined>
export function useState<T>(initial: T | (() => T)): StatePair<T>
export function useState<T>(initial?: T | (() => T)): StatePair<T | undefined> {
  type State = T | undefined
  return useReducer(basicReducer as (state: State, action: Next<State>) => State, initial, firstState)
}

/** The state that `initial` stands for: a function makes it. */
export const firstState = <T>(initial: T | (() => T)): T =>
  typeof initial === 'function' ? (initial as () => T)() : initial

interface StateEntry<S, A> extends CompatState {
  value: S
  reducer: (state: S, action: A) => S
  dispatch: (action: A) => void
}

/** `useReducer`: `[state, dispatch]`. A function as the first state is kept, as in React; `init` makes one. */
export function useReducer<S, A>(reducer: (state: S, action: A) => S, initial: S): [S, (action: A) => void]
export function useReducer<S, A, I>(
  reducer: (state: S, action: A) => S,
  initialArg: I,
  init: (arg: I) => S,
): [S, (action: A) => void]
export function useReducer<S, A>(
  reducer: (state: S, action: A) => S,
  initialArg: S,
  init?: (arg: S) => S,
): [S, (action: A) => void] {
  const x = requireInstance()
  const i = getHookIndex()
  if (x.hooks.length <= i) {
    const made = init as ((arg: S) => S) | undefined
    const created: StateEntry<S, A> = {
      // A plain value of `useState` sets up nothing.
      value:
        made && (made !== firstState || typeof initialArg === 'function') ? keep(x, {}, () => made(initialArg)) : initialArg,
      reducer,
      // Made once: its identity never changes.
      dispatch: (action) => {
        const next = created.reducer(created.value, action)
        if (Object.is(created.value, next)) return
        created.value = next
        x.scheduleRerender(created)
      },
    }
    x.hooks.push(created)
  }
  const entry = x.hooks[i] as StateEntry<S, A>
  // The reducer of the latest render: it may close over props.
  entry.reducer = reducer
  entry.shown = entry.value

  return [entry.value, entry.dispatch]
}

// ─── Effects ─────────────────────────────────────────────────────────────────

function depsChanged(a: DependencyList | undefined, b: DependencyList | undefined): boolean {
  return !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]))
}

function useEffectAt(when: CompatEffect['when'], fn: () => unknown, deps: DependencyList | undefined): void {
  const owner = requireInstance()
  const i = getHookIndex()
  let entry = owner.hooks[i] as CompatEffect | undefined
  if (entry && !depsChanged(entry.deps, deps)) return
  if (!entry) {
    const created: CompatEffect = { when, fn, deps, owner }
    owner.hooks.push(created)
    owner.ends.push(() => endEffect(created))
    entry = created
  }
  entry.fn = fn
  entry.deps = deps
  owner.effects.push(entry)
}

/** `useEffect`: runs after the render when `deps` change, and its cleanup before the next run and at the end. */
export function useEffect(fn: () => (() => void) | void, deps?: DependencyList): void {
  useEffectAt(PASSIVE, fn, deps)
}

/** `useLayoutEffect`: runs as soon as the DOM is in place, a child's before its parent's. */
export function useLayoutEffect(fn: () => (() => void) | void, deps?: DependencyList): void {
  useEffectAt(LAYOUT, fn, deps)
}

/** `useInsertionEffect`: runs before the layout effects, for libraries that insert styles. */
export function useInsertionEffect(fn: () => (() => void) | void, deps?: DependencyList): void {
  useEffectAt(INSERTION, fn, deps)
}

export type CompatRef<T> = { current: T | null } | RefCallback<T> | null | undefined

/** `useImperativeHandle`: puts what `init` returns into a parent's ref. */
export function useImperativeHandle<T>(ref: CompatRef<T>, init: () => T, deps?: DependencyList): void {
  useLayoutEffect(() => {
    const set = (value: T | null): unknown =>
      typeof ref === 'function' ? ref(value) : ref && void (ref.current = value)
    const cleanup = set(init())

    return typeof cleanup === 'function' ? (cleanup as () => void) : () => void set(null)
  }, deps)
}

// ─── Memoization and refs ────────────────────────────────────────────────────

interface MemoEntry<T> extends Keeper {
  value: T
  deps: DependencyList | undefined
}

/** The value of the last call, until `deps` change. */
function useKept<T>(make: (x: CompatInstance, entry: Keeper) => T, deps: DependencyList | undefined): T {
  const x = requireInstance()
  const i = getHookIndex()
  const entry = (x.hooks[i] ?? {}) as MemoEntry<T>
  if (!x.hooks[i] || depsChanged(entry.deps, deps)) {
    entry.value = make(x, entry)
    entry.deps = deps
    x.hooks[i] = entry
  }

  return entry.value
}

/** `useMemo`: the value of the last call, until `deps` change. */
export function useMemo<T>(fn: () => T, deps?: DependencyList): T {
  return useKept((x, entry) => keep(x, entry, fn), deps)
}

/** `useCallback`: the function of the last call, until `deps` change. */
export function useCallback<T extends (...args: never[]) => unknown>(fn: T, deps?: DependencyList): T {
  return useKept(() => fn, deps)
}

/** `useRef`: the same `{ current }` in every render. */
export function useRef<T>(initial: T): { current: T }
export function useRef<T>(initial: T | null): { current: T | null }
export function useRef<T = undefined>(): { current: T | undefined }
export function useRef<T>(initial?: T): { current: T | undefined } {
  // `useRef()` starts at `undefined`: `if (ref.current === undefined) …` depends on it.
  return useKept(() => ({ current: initial }), [])
}

/**
 * `useEffectEvent`: the same function in every render, which calls the `fn` of
 * the last one. An effect that calls it reads the newest props and state, and
 * does not run again when they change.
 */
export function useEffectEvent<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn)
  latest.current = fn

  return useKept(() => (...args: A) => latest.current(...args), [])
}

let ids = 0

/** `useId`: a string that is this hook's own, the same in every render. */
export function useId(): string {
  return useKept(() => `:r${(ids++).toString(36)}:`, [])
}

type Named = { displayName?: string; name?: string }

const nameOf = (type: Named, otherwise: string): string => type.displayName || type.name || otherwise

/**
 * `memo`: a component that is not rendered again by its parent when its props
 * are shallowly equal. What the component asks for itself (state, a context, a
 * store) always renders.
 */
export function memo<P extends object>(
  component: ComponentType<P>,
  areEqual: (prevProps: P, nextProps: P) => boolean = (last, next) =>
    shallowEqualProps(last as Props, next as Props),
): NamedComponent<P> {
  const wrapped = component as unknown as ComponentFn
  // A class or a Pyreon component has no body to call here: it is shown as an element.
  const body =
    component.prototype?.[CLASS_BODY] || isNativeCompat(component)
      ? (props: P) => compatElement(wrapComponent, wrapped, props as Props, null)
      : (component as (props: P) => VNodeChild)
  // For a call outside of a render (a test that calls the component).
  const outside: unknown[] = []

  const memoized = (props: P): VNodeChild => {
    const x = getCurrentInstance()
    const hooks = x?.hooks ?? outside
    const i = x ? getHookIndex() : 0
    const last = hooks[i] as { props: P; shown: VNodeChild } | undefined
    if (last && !x?.self && areEqual(last.props, props)) return x ? keepLast(x, last.shown) : last.shown
    // Its place comes before the places of the hooks in the body.
    hooks[i] = last
    const shown = body(props)
    hooks[i] = { props, shown }

    return shown
  }
  memoized.displayName = nameOf(component as Named, 'Memo')

  return memoized
}

/** `forwardRef`: the ref is a prop here, so it is only handed over as the second argument. */
export function forwardRef<T, P = object>(
  body: (props: PropsWithoutRef<P>, ref: ForwardedRef<T>) => VNodeChild,
): NamedComponent<PropsWithoutRef<P> & RefAttributes<T>> {
  const forwarded: NamedComponent<PropsWithoutRef<P> & RefAttributes<T>> = ({ ref, ...rest }) =>
    body(rest as unknown as PropsWithoutRef<P>, ref ?? null)
  forwarded.displayName = nameOf(body as Named, 'ForwardRef')

  return forwarded
}

// ─── Context ─────────────────────────────────────────────────────────────────

/** What one Provider holds: its value and the instances that read it. */
interface ContextFrame<T> {
  value: T
  readers: Set<CompatInstance>
}

/** A context of the layer. A Pyreon context can be read with `useContext` as well. */
export interface CompatContext<T> {
  (props: { value: T; children?: VNodeChild }): VNodeChild
  /** @internal The Pyreon context that finds the nearest Provider. */
  readonly _frames: Context<ContextFrame<T>>
  readonly defaultValue: T
  /** The context itself: `<Theme value={…}>` and `<Theme.Provider value={…}>` are the same. */
  Provider: CompatContext<T>
  Consumer: (props: { children: (value: T) => VNodeChild }) => VNodeChild
  displayName?: string
}

/** `createContext`: a value for everything below its `Provider`. */
export function createContext<T>(defaultValue: T): CompatContext<T> {
  const frames = coreContext<ContextFrame<T>>({ value: defaultValue, readers: new Set() })
  const context = (({ value, children }) => {
    const { hooks } = requireInstance()
    if (getHookIndex() >= hooks.length) {
      const created: ContextFrame<T> = { value, readers: new Set() }
      hooks.push(created)
      provide(frames, created)
    }
    const frame = hooks[0] as ContextFrame<T>
    if (!Object.is(frame.value, value)) {
      frame.value = value
      for (const reader of frame.readers) reader.scheduleRerender()
    }

    return children ?? null
  }) as CompatContext<T>

  return Object.assign(context, {
    _frames: frames,
    defaultValue,
    Provider: context,
    Consumer: (({ children }) => children(useContext(context))) satisfies CompatContext<T>['Consumer'],
  })
}

/** `useContext`: the value of the nearest Provider; a change of it renders this component again. */
export function useContext<T>(context: CompatContext<T> | Context<T>): T {
  if (!('_frames' in context)) return coreUseContext(context)
  const { readers, value } = coreUseContext(context._frames)
  // No hook slot: `use(context)` may stand in a condition. A server render
  // reads the value and follows no change of it.
  const reader = noteHook()
  if (reader && !_requestOwner() && !readers.has(reader)) {
    readers.add(reader)
    reader.ends.push(() => readers.delete(reader))
  }

  return value
}

/** What React and Preact write on a promise that `use` got. A library may have done it before. */
interface Answer<T> extends PromiseLike<T> {
  status?: 'pending' | 'fulfilled' | 'rejected'
  value?: T
  reason?: unknown
}

/**
 * `use`: the value of a context or of a promise, also in a condition. While the
 * promise is open the nearest `<Suspense>` shows its fallback, and the body runs
 * again after it. An error of the promise goes to the nearest error boundary.
 * The promise has to be the same one in every render.
 */
export function use<T>(resource: CompatContext<T> | Context<T> | PromiseLike<T>): T {
  if (!('then' in resource)) return useContext(resource)
  // Also when the answer is there already: the component is one of the layer, and a browser may not have the answer.
  const asks = noteHook()
  let answer: Answer<T> = resource
  if (asks) {
    answer = ((asks.asks ??= [])[promises++] ??= resource) as Answer<T>
    // The body has made another one, and nobody waits for it.
    if (answer !== resource) resource.then(noop, noop)
  }
  if (answer.status === 'fulfilled') return answer.value as T
  if (answer.status === 'rejected') throw answer.reason
  const x = requireInstance()
  if (!answer.status) {
    answer.status = 'pending'
    answer.then(
      (value) => {
        answer.status = 'fulfilled'
        answer.value = value
      },
      (reason) => {
        answer.status = 'rejected'
        answer.reason = reason
      },
    )
  }
  x.waits = true
  if (_requestOwner()) x.out = answer.then(() => bodyAgain(x), () => bodyAgain(x)) as unknown as VNodeChild
  else {
    const again = (): void => x.scheduleRerender(ANSWER)
    // Settles after that render: a second promise it finds joins the first, and the fallback stays.
    const rendered = Promise.resolve(answer.then(again, again))
    // The body caught the error of an earlier `use` in it: this one waits in its place.
    const before = x.wait
    // What the server sent stays on the page meanwhile, not the fallback.
    x.wait = x.slot.t ? undefined : coreUseContext(SuspenseBoundaryContext)?.register(rendered, null)
    before?.()
  }
  throw answer
}

/** On a server the output of a body that waits is the promise of the next one. */
function bodyAgain(x: CompatInstance): VNodeChild {
  x.waits = false
  startAfresh(x)
  let out: VNodeChild
  const hooks = _hooksOfRun(() => {
    try {
      out = x.render(x, { ...x.props })
    } catch (err) {
      if (!x.waits) throw err
      out = x.out
    }
  })
  if (x.waits) endRun(x, hooks)

  return out
}

// ─── Stores ──────────────────────────────────────────────────────────────────

interface StoreEntry extends CompatState {
  read: () => unknown
  from?: unknown
  stop?: (() => void) | undefined
}

/** `useSyncExternalStore`: follows a store that is not made of hooks. */
export function useSyncExternalStore<T>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
  getServerSnapshot?: () => T,
): T {
  const x = requireInstance()
  const i = getHookIndex()
  // A server render reads the store and never subscribes. React refuses a
  // store without a server snapshot there; here it shows the client's.
  if (_requestOwner()) {
    x.hooks[i] = null

    return (getServerSnapshot ?? getSnapshot)()
  }
  const shown = getSnapshot()
  let entry = x.hooks[i] as StoreEntry | undefined
  if (!entry) {
    const created: StoreEntry = { value: shown, read: getSnapshot }
    x.hooks.push(created)
    x.ends.push(() => created.stop?.())
    entry = created
  }
  const store = entry
  // The snapshot function of the latest render: it may close over props.
  store.read = getSnapshot
  store.value = store.shown = shown
  if (store.from !== subscribe) {
    store.stop?.()
    store.from = subscribe
    store.stop = subscribe(() => {
      store.value = store.read()
      if (!Object.is(store.value, store.shown)) x.scheduleRerender(store)
    })
  }

  return shown
}

// ─── Errors from below ───────────────────────────────────────────────────────

const FAILED = 1
const RETRIES = 2

interface BoundaryEntry {
  take: (err: unknown) => void
  state: number
  /** What it took last, until it shows something without a failure. */
  error?: unknown
}

/**
 * Hook: this component takes the errors of what it shows. `take` changes its
 * state, or leaves the error to the boundary above. So does an error in what it
 * shows instead. `every`: also the errors that come while the first one waits
 * to be shown (Preact), and not only that first one (React).
 */
export function useErrorsBelow(take: (err: unknown) => void, every?: boolean): void {
  const x = requireInstance()
  const i = getHookIndex()
  let entry = x.hooks[i] as BoundaryEntry | undefined
  if (!entry) {
    const created: BoundaryEntry = { take, state: 0 }
    x.hooks.push(created)
    entry = created
    const outer = coreUseContext(ErrorBoundaryContext)
    // The one that this boundary took, and throws on, is reported.
    const above = (err: unknown, isReported = created.state > 0 && err === created.error): boolean =>
      outer?.(err, isReported) ?? false
    x.above = above
    _takesUpdateErrors()
    provide(ErrorBoundaryContext, (err, isReported) => {
      // `redirect()` and `notFound()` are not errors.
      if (created.state === RETRIES || _isFlowControl(err)) return above(err, isReported)
      const before = x.asked.length
      // Once one has failed, the render that shows it is on its way.
      const first = created.state !== FAILED
      if (first || every) created.take(err)
      if (first && x.asked.length === before) return above(err, isReported)
      created.state = FAILED
      created.error = err
      if (!isReported) reportError({ component: 'ErrorBoundary', phase: 'render', error: err, timestamp: Date.now() })

      return true
    })
  }
  const mine = entry
  mine.take = take
  if (mine.state !== FAILED) return
  mine.state = RETRIES
  const fn = (): void => {
    mine.state = 0
    mine.error = undefined
  }
  x.effects.push({ when: LAYOUT, owner: x, fn })
}
