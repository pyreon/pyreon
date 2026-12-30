/** Resources: data that is loaded, and who waits for it. */
import { createContext, h, nativeCompat, onMount, provide, SuspenseBoundaryContext, useContext, type VNodeChild } from '@pyreon/core'
import { _suspenseHydrating } from '@pyreon/core/internal'
import { batch, computed, getContextOwner, runUntracked, runWithContextOwner } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { on } from './on'
import { childrenOf, runAtEnd, Runs } from './owner'
import { type Accessor, createRenderEffect, createSignal, isReadByEffect, noteOpen, runWaiting, type Setter, type Waiting } from './primitives'

// Dev-mode counter sink — see packages/internals/perf-harness for contract.
const _countSink = globalThis as { __pyreon_count__?: (name: string, n?: number) => void }

/**
 * Solid's resource — async data fetching with reactive source tracking.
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
  mutate: Setter<T>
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

  return makeResource(source, fetcher, options)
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

/** A request reads now what it needs, and not the page what it shows. */
let isAsking = false

function asking<T>(fn: () => T): T {
  const outer = isAsking
  isAsking = true
  try {
    return fn()
  } finally {
    isAsking = outer
  }
}

/** The page of a server reads it outside every `<Suspense>`, where nobody waits. */
const isAhead = (): boolean => _requestOwner() !== null && !isAsking && !useContext(SuspenseBoundaryContext)

/**
 * What a page shows without waiting is what it shows first in a browser. A server sends that too, also when the data is there by
 * then, because a browser takes the page over as it is.
 */
function asInBrowser<T>(get: () => T): () => T {
  if (!_requestOwner()) return get
  const first = get()

  return () => (isAhead() ? first : get())
}

// oxlint-disable-next-line max-lines-per-function -- a request, its answer and who waits share one state, and nobody else sees it
function makeResource<T, S, R>(
  source: ResourceSource<S>,
  fetcher: ResourceFetcher<S, T, R>,
  options: ResourceOptions<T> | undefined,
): ResourceReturn<T, R> {
  const place = getContextOwner()
  /** End with the value of the source that they ask for, or with the resource. */
  const runs = new Runs()
  /** Later than this, a request in a transition leaves the page as it is. */
  let isMade = false
  /** There was an answer, or an initial value stands for one. */
  let resolved = options !== undefined && 'initialValue' in options
  const [data, setData] = createSignal<T | undefined>(options?.initialValue)
  const [error, setError] = createSignal<Error | undefined>(undefined)
  const [state, setState] = createSignal<ResourceState>(resolved ? 'ready' : 'unresolved')
  const loading = () => state() === 'pending' || state() === 'refreshing'

  // Read twice: by the effect that follows it, and for each request.
  const lookup =
    typeof source === 'function' && !_requestOwner() ? computed(source as () => S | Falsy) : source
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
      if (process.env.NODE_ENV !== 'production') {
        _countSink.__pyreon_count__?.('solid-compat.createResource.staleDiscarded')
      }

      return
    }
    const ended = running
    running = undefined
    if (answer) resolved = true
    const failure = answer && 'error' in answer ? toError(answer.error) : undefined
    try {
      batch(() => {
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
    const key = typeof lookup === 'function' ? asking(lookup as () => S | Falsy) : lookup
    const request = ++last
    // Nothing to ask for, and a request that is running is not needed any more.
    if (key === false || key === null || key === undefined) return void finish(request)
    asked = true
    const ask = () => fetcher(key, { value: data(), refetching })
    let answer: Promise<T> | T
    try {
      answer = asking(() => runWithContextOwner(place, () => runs.run(ask)))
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
    running.keeps = (resolved || isMade) && _transition !== null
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

  // Whoever waits for a resource that is removed waits no longer.
  runAtEnd(() => {
    last++
    running?.end()
    running = undefined
    runs.end()
  })
  holdResource({ start: _requestOwner() ? start : () => {}, pending: () => running?.until })
  if (!_requestOwner() && typeof lookup === 'function') {
    // Only another value of the source asks for another request.
    createRenderEffect(
      on(lookup as () => S | Falsy, () => {
        runs.end()
        load(false)
      }),
    )
  } else start()
  isMade = true

  const shown = { data: asInBrowser(data), error: asInBrowser(error), state: asInBrowser(state) }
  const isLoading = () => shown.state() === 'pending' || shown.state() === 'refreshing'
  const value = (): T | undefined => {
    const err = shown.error()
    // The nearest `<ErrorBoundary>` shows it, until another request is running.
    if (err && !isLoading()) throw err

    return shown.data()
  }
  const read = (): T | undefined => {
    if (_requestOwner()) {
      if (!resolved || isAhead()) noteOpen()
    } else if (!isReadByEffect() && loading() && running && !running.keeps && !_suspenseHydrating()) {
      // The page waits for what it shows, not for what an effect reads, and once more for a later request. It waits until the
      // resource is answered or removed, also when who read it is gone (`null`).
      useContext(SuspenseBoundaryContext)?.register(running.until, null)
    }

    return value()
  }
  const resource = Object.defineProperties(read, {
    loading: { get: isLoading, enumerable: true },
    error: { get: shown.error, enumerable: true },
    latest: { get: () => (resolved ? value() : read()), enumerable: true },
    state: { get: shown.state, enumerable: true },
  }) as Resource<T>

  return [resource, { mutate: setData, refetch }]
}

// ─── startTransition / useTransition ────────────────────────────────────────

/** The requests of the running transition, from its start until the updates it asked for have run. */
let _transition: Promise<void>[] | null = null
/** How many transitions wait for their requests. */
const [pending, setPending] = createSignal(0)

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
  if (requests.length === 0) return
  setPending((many) => many + 1)
  await Promise.all(requests)
  setPending((many) => many - 1)
}

export type Transition = [Accessor<boolean>, (fn: () => void) => Promise<void>]

/** Solid's `useTransition`: whether a transition waits for its requests, and `startTransition`. */
export function useTransition(): Transition {
  return [() => pending() > 0, startTransition]
}

// ─── Who waits ───────────────────────────────────────────────────────────────
//
// Where the page is new in a browser, the nearest `<Suspense>` shows its fallback until the data is there. A server sends the
// content with its data, and the page that takes it over in the browser waits as well: the nodes of the server stand until
// then. The body of a component runs once, so there the CONTENT is held, and what it reads is read when the data is there.
// Without a `<Suspense>` nobody waits, as in Solid.

/** What waiting content knows of a resource. */
interface Held {
  pending: () => Promise<unknown> | undefined
  /** Send the first request, unless it was sent. Its source may have been waiting for another resource. */
  start: () => void
}

/** The resources that one component made, and those of the components above it that nobody has waited for. */
interface Frame {
  made: Held[]
  above: Frame | null
}

const Frames = /* @__PURE__ */ createContext<Frame | null>(null)
let frame: Frame | null = null

const holdResource = (resource: Held): void => {
  frame?.made.push(resource)
}

/** On a server, and while a page from one is taken over. Both have to make the same components around the content. */
export const isHeld = (): boolean => _requestOwner() !== null || _suspenseHydrating()

async function settled(resources: Held[], content: VNodeChild): Promise<() => VNodeChild> {
  for (;;) {
    for (const { start } of resources) start()
    const requests = resources.flatMap((resource) => resource.pending() ?? [])
    if (requests.length === 0) return () => content
    await Promise.allSettled(requests)
  }
}

/** An async component: every renderer waits for it and keeps its place. */
const Arrives = /* @__PURE__ */ nativeCompat((props: { content: Promise<unknown> }) => props.content as unknown as VNodeChild)

const waitFor = (resources: Held[], content: VNodeChild): VNodeChild =>
  h(Arrives, { content: settled(resources, content) })

/** Lets the effects of the component run that waited for this content. */
const Content = /* @__PURE__ */ nativeCompat(({ content, own }: { content: VNodeChild; own: Waiting }): VNodeChild => {
  onMount(() => {
    const { effects } = own
    own.effects = null
    for (const run of effects ?? []) run()
  })

  return content
})

/** The content of a `<Suspense>` waits for what was made above it, too. */
export const Awaits = /* @__PURE__ */ nativeCompat((props: { children?: VNodeChild }): VNodeChild => {
  const resources: Held[] = []
  for (let at = useContext(Frames); at; at = at.above) resources.push(...at.made)

  const content = childrenOf(props)

  return resources.length > 0 ? waitFor(resources, content) : content
})

/** Run a body whose content waits for the resources that the body makes. */
export function runHeld(body: () => VNodeChild): VNodeChild {
  const outer = frame
  const own: Frame = { made: [], above: useContext(Frames) }
  const held: Waiting = { effects: null }
  frame = own
  let content: VNodeChild
  try {
    content = runWaiting(held, body)
  } finally {
    frame = outer
  }
  if (own.made.length === 0) return content
  if (useContext(SuspenseBoundaryContext)) {
    held.effects = []

    return waitFor(own.made, h(Content, { content, own: held }))
  }
  provide(Frames, own)

  return content
}
