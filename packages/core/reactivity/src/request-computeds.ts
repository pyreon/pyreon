/**
 * One value per request, for computeds on a server.
 *
 * A server evaluates a module-level computed for many visitors, so when its
 * evaluation reads something of the current request (context, a store, the
 * request itself, the query cache) it keeps no value: `_dirty` 4, linked to no
 * source. Every request gets a node of its own, a computed over the same
 * function, which ends with the request.
 *
 * - This holds for every computed, wherever it was created: where a module is
 *   evaluated (at startup, or inside the request that first imports it) does
 *   not tell who will read it.
 * - The evaluation that finds out is handed over to the node of its request
 *   (`Trial`), so nothing is evaluated twice.
 * - A node never gets a node, so this cannot recurse without end.
 * - A node is evaluated inside its own request, also when a write made by
 *   another request is what refreshes it.
 * - A request that has ended gets one value, evaluated untracked, and no node:
 *   nothing would dispose it.
 * - Outside every request there is one node too, unless the value came from a
 *   request the application tracks itself (`noteOwnSource`): the renderer
 *   cannot tell those apart, so nothing is kept there.
 *
 * Only `@pyreon/runtime-server` imports this (through `./internal`) and installs
 * it, so no browser downloads it.
 */
import { _errorHandler } from './effect'
import type { Computed, ComputedFn, StatefulFn } from './computed'
import { createComputed, propagateEagerChange, readDisposed } from './computed'
import { _bound, _currentScope, type EffectScope, runWithContextOwner, setCurrentScope } from './scope'
import { cleanupLocalDeps, runVerify, type SubscriberHost, trackSubscriber } from './tracking'

/** @internal What a computed asks of a server. Null in a browser. */
export interface RequestComputeds {
  /**
   * Evaluate `read`. When it cannot keep the value it is left at `_dirty` 4,
   * and the result is the value of the current request. `gate`: its explicit
   * `equals`, if any.
   */
  verify<T>(
    read: ComputedFn<T>,
    recompute: () => void,
    fn: () => T,
    gate: false | ((prev: T, next: T) => boolean),
  ): T
  /** `fn` at the place where its computed was created: `owner` answers with it, or with `null` once it is let go of. */
  placed<T>(fn: () => T, owner: () => EffectScope | null): () => T
  /** `read` was created: if a request is active, its errors are for that request. */
  created(read: ComputedFn<unknown>): void
  /** `read` was disposed: decide what its next read does. */
  disposed(read: ComputedFn<unknown>, initialized: boolean): void
  /** The application answers from a request it tracks itself. */
  noteOwnSource(): void
}

/** @internal How the renderer knows its requests. */
export interface RequestHost {
  /** The owner scope of the current request, without counting as a read of it. */
  current(): EffectScope | null
  /** Run `fn` inside `request`, or outside every request (`null`). */
  runIn<T>(request: EffectScope | null, fn: () => T): T
}

/** Something of the current request was read since the running evaluation began. */
let requestRead = false
/** The same, for a request only the application knows. */
let ownSourceRead = false

/** @internal The renderer reports every read of the current request (see its `request-store.ts`). */
export function _noteRequestRead(): void {
  requestRead = true
}

/** What answers for a computed in one request: a node, or the one value of a request that has ended. */
type Answer = Computed<unknown> | { _dirty: 0; _value: unknown }
/** Stands for "no request": code on a server that runs outside every request. */
const noRequest = {}

/** An evaluation of a computed that could not keep the value: what it read, and how it ended. */
interface Trial<T> {
  readonly deps: SubscriberHost[]
  readonly own: boolean
  readonly value: T
  readonly error: { thrown: unknown } | undefined
}

/** Finish `trial` in the frame that runs now: the same reads, and the same result. */
function replay<T>(trial: Trial<T>): T {
  requestRead = true
  ownSourceRead ||= trial.own
  for (const dep of trial.deps) trackSubscriber(dep)
  if (trial.error !== undefined) throw trial.error.thrown

  return trial.value
}

/**
 * `fn` at the place where its computed was created, for as long as that place
 * answers the code that runs (`_isLive`: an owner of a render answers in its own
 * request only); else at the place of the reader.
 */
function placed<T>(fn: StatefulFn<T>, owner: () => EffectScope | null): StatefulFn<T> {
  if (owner() === null) return fn
  const run: StatefulFn<T> = () => {
    const place = owner()

    return place?._isLive() ? runWithContextOwner(place, fn) : fn()
  }
  if (fn._swap !== undefined) run._swap = fn._swap

  return run
}

/** `fn` for one request: with state of its own (see `StatefulFn`), and `trial` for its first evaluation. */
function lineOf<T>(fn: StatefulFn<T>, trial?: Trial<T>): StatefulFn<T> {
  const swap = fn._swap
  if (swap === undefined && trial === undefined) return fn
  let first = trial
  // The trial left its state in `fn`: it belongs to this request.
  let state = trial === undefined ? undefined : swap?.(undefined)
  const run: StatefulFn<T> = () => {
    if (first !== undefined) {
      const done = first
      first = undefined

      return replay(done)
    }
    if (swap === undefined) return fn()
    const outer = swap(state)
    try {
      return fn()
    } finally {
      state = swap(outer)
    }
  }
  if (swap !== undefined) {
    run._swap = (next) => {
      const held = state
      state = next

      return held
    }
  }

  return run
}

/**
 * A node belongs to its request, not to the scope its first reader happens
 * to run in: every reader of the request shares it, and that scope may stop
 * first.
 */
function createNode<T>(
  request: EffectScope | null,
  line: () => T,
  equals: (prev: T, next: T) => boolean,
  eager: boolean,
): Computed<T> {
  const outer = _currentScope()
  setCurrentScope(request)
  try {
    // No place of its own: `line` has the one of the computed it answers for.
    return createComputed(line, equals, eager, undefined, null)
  } finally {
    setCurrentScope(outer)
  }
}

/**
 * A direct listener (a compiled text binding) sits on `read`, which links to
 * no source, so the node outside every request tells it. Called once, as the
 * node is created; it goes with the node.
 */
function tellListeners<T>(node: Computed<T>, read: ComputedFn<T>): void {
  node.direct(() => {
    read._d1?.()
    if (read._d !== null) for (const update of [...read._d]) update()
  })
}

/** @internal Installed with `_setRequestOwnerReader`. */
export function _computedsPerRequest(host: RequestHost): RequestComputeds {
  /** By the computed they answer for, then by request. */
  const answersOf = new WeakMap<object, WeakMap<object, Answer>>()
  /** The nodes, with the request each belongs to. */
  const requestOf = new WeakMap<object, object>()

  /** The value of a computed at `_dirty` 4 for the current request. `trial`: the evaluation that just found out. */
  function answer<T>(
    read: ComputedFn<T>,
    fn: () => T,
    equals: (prev: T, next: T) => boolean,
    eager: boolean,
    trial?: Trial<T>,
  ): T {
    requestRead = true
    if (requestOf.has(read)) {
      // The node for "no request", over a request only the application knows.
      try {
        return trial === undefined ? lineOf(fn)() : replay(trial)
      } catch (err) {
        _errorHandler(err)

        return undefined as T
      }
    }
    let answers = answersOf.get(read)
    if (answers === undefined) answersOf.set(read, (answers = new WeakMap()))
    const request = host.current()
    const known = answers.get(request ?? noRequest)
    if (known !== undefined) return (typeof known === 'function' ? known() : known._value) as T
    if (read._disposed || request?._isLive() === false) {
      // Kept, so that computeds over computeds do not evaluate each other
      // again on every read.
      const once = { _dirty: 0 as const, _value: undefined as T }
      answers.set(request ?? noRequest, once)

      return readDisposed(once, lineOf(fn, trial), true)
    }
    const node = createNode(request, lineOf(fn, trial), equals, eager)
    requestOf.set(node, request ?? noRequest)
    answers.set(request ?? noRequest, node)
    if (request === null) tellListeners(node, read)

    return node()
  }

  return {
    placed,
    verify<T>(
      read: ComputedFn<T>,
      recompute: () => void,
      fn: () => T,
      gate: false | ((prev: T, next: T) => boolean),
    ): T {
      const equals = gate || Object.is
      const eager = gate !== false
      if (read._dirty === 4) return answer(read, fn, equals, eager)
      const outerRead = requestRead
      const outerOwn = ownSourceRead
      requestRead = ownSourceRead = false
      // Only a source marks a computed again, so one with sources had a value.
      const hadValue = read._deps.length > 0
      const home = requestOf.get(read)
      const run =
        home === undefined || home === (host.current() ?? noRequest)
          ? fn
          : () => host.runIn(home === noRequest ? null : (home as EffectScope), fn)
      let next = undefined as T
      let error: { thrown: unknown } | undefined
      try {
        next = runVerify(recompute, read._deps, run, null)
      } catch (thrown) {
        error = { thrown }
      }
      const keeps = !requestRead || (home !== undefined && (home !== noRequest || !ownSourceRead))
      const own = ownSourceRead
      // The computed around this one, if any, holds the same request's value.
      requestRead ||= outerRead
      ownSourceRead ||= outerOwn
      if (keeps) {
        // Disposed by its own first evaluation: that value is the last one.
        if ((read._dirty as number) === 4) read._dirty = 3
        if (error !== undefined) throw error.thrown

        return next
      }
      const trial: Trial<T> = { deps: read._deps.slice(), own, value: next, error }
      cleanupLocalDeps(read._deps, recompute)
      read._value = undefined as T
      read._dirty = 4
      // Those who read the kept value must run again.
      if (hadValue) propagateEagerChange(read)

      return answer(read, fn, equals, eager, trial)
    },
    created(read) {
      if (host.current() !== null) read._report = _bound(_errorHandler)
    },
    disposed(read, initialized) {
      if (read._dirty === 4) {
        // The nodes of other requests end with their requests.
        const answers = answersOf.get(read)
        for (const key of [noRequest, host.current()]) {
          const known = key === null ? undefined : answers?.get(key)
          if (typeof known === 'function') known.dispose()
        }
      } else if (read._dirty !== 0) {
        // The one evaluation it may still get belongs to its reader's request.
        read._dirty = initialized ? 3 : 4
      }
    },
    noteOwnSource() {
      requestRead = ownSourceRead = true
    },
  }
}
