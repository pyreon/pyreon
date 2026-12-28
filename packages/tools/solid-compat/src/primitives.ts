/** Signals, effects and memos with the names, the options and the order they have in Solid. */
import { SuspenseBoundaryContext, useContext } from '@pyreon/core'
import { ErrorBoundaryContext } from '@pyreon/core/internal'
import { computed, effect, onCleanup as endWithRun, runUntracked, signal } from '@pyreon/reactivity'
import { _effectOwned, _errorHandler, _reportLater, _requestOwner, _t } from '@pyreon/reactivity/internal'
import { _afterPage } from '@pyreon/runtime-dom/compat'
import { currentOwner, runAtEnd, runOwned, Runs } from './owner'
import { noteRead } from './reads'

export type Accessor<T> = () => T
export type Setter<T> = (v: T | ((prev: T) => T)) => T
export type Signal<T> = [Accessor<T>, Setter<T>]
export type { Accessor as SignalGetter, Setter as SignalSetter }

export interface EffectOptions {
  /** Solid's debugger shows it. Here it changes nothing. */
  name?: string
}

export interface CreateSignalOptions<T> extends EffectOptions {
  /** Says when a new value is the old one, so nobody hears of it. `false`: never. */
  equals?: false | ((prev: T, next: T) => boolean)
}
export type { CreateSignalOptions as MemoOptions, CreateSignalOptions as SignalOptions }

/** What Solid compares values with where nothing else is given. */
export const equalFn = <T>(a: T, b: T): boolean => a === b

// ─── createSignal ────────────────────────────────────────────────────────────

export function createSignal<T>(): Signal<T | undefined>
export function createSignal<T>(initialValue: T, options?: CreateSignalOptions<T>): Signal<T>
export function createSignal<T>(
  initialValue?: T,
  { equals = equalFn }: CreateSignalOptions<T | undefined> = {},
): Signal<T | undefined> {
  // In an object: a signal does not tell anybody of a value it has already.
  const held = signal<{ value: T | undefined }>({ value: initialValue })

  return [
    () => {
      noteRead()

      return held().value
    },
    (given) => {
      const { value } = held.peek()
      const next = typeof given === 'function' ? (given as (prev: T | undefined) => T)(value) : given
      // What runs again now belongs to its own owner, not to the code that sets the signal.
      if (!equals || !equals(value, next)) runOwned(null, () => held.set({ value: next }))

      return next
    },
  ]
}

// ─── createEffect ────────────────────────────────────────────────────────────

type EffectFunction<T> = ((prev: T) => T) | ((prev?: T) => T) | (() => void)

/**
 * Solid's `createEffect`: runs once the page is right, the first time and after every change of what it read. `fn` gets what
 * its last run returned. It does not run on a server.
 */
export function createEffect<T>(fn: EffectFunction<T>, initialValue?: T, _options?: EffectOptions): void {
  if (_requestOwner()) return
  const boundary = useContext(SuspenseBoundaryContext)
  const runs = new Runs(true)
  const again = signal(0)
  let value = initialValue
  let state: 'waits' | 'due' | 'done' | 'ended' = 'done'
  const later = (): void => _afterPage(run)
  function run(): void {
    // A `<Suspense>` keeps its content off the page until all of it is there.
    if (state === 'ended' || boundary?.hold(later)) return
    state = 'due'
    again.update((n) => n + 1)
  }
  // It keeps what a run made until the next one begins, and not until something changes.
  const watch = _effectOwned(() => {
    again()
    if (state !== 'due') {
      if (state === 'done') later()
      if (state !== 'ended') state = 'waits'

      return
    }
    state = 'done'
    watch.dispose(true)
    runs.end()
    value = runs.run(() => (fn as (prev?: T) => T)(value))
  }, true)
  runAtEnd(() => {
    state = 'ended'
    watch.dispose()
    runs.end()
  })
}

/**
 * Solid's `createRenderEffect` and `createComputed`: run at once, and again while the page is updated. On a server they run
 * once.
 */
export function createRenderEffect<T>(fn: EffectFunction<T>, initialValue?: T, _options?: EffectOptions): void {
  const runs = new Runs()
  let value = initialValue
  const run = (): void => {
    value = runs.run(() => (fn as (prev?: T) => T)(value))
  }
  if (_requestOwner()) {
    runUntracked(run)
    runAtEnd(() => runs.end())

    return
  }
  const watch = effect(() => {
    runs.end()
    run()
  })
  runAtEnd(() => {
    watch.dispose()
    runs.end()
  })
}

export { createRenderEffect as createComputed }

/** Solid's `onMount`: an effect that follows nothing. A function that `fn` returns runs when its owner ends. */
export function onMount(fn: () => (() => void) | void): void {
  createEffect(() => {
    const end = runUntracked(fn)
    if (typeof end === 'function') runAtEnd(end, true)
  })
}

// ─── createMemo ──────────────────────────────────────────────────────────────

/** What is computed on a server now, and whether something it read is still loading. */
let asking: { isOpen: boolean } | null = null

/** Something that is read now is still loading: a memo on a server has to ask again. */
export function noteOpen(): void {
  if (asking) asking.isOpen = true
}

/** Nothing reacts on a server. A memo keeps its value, unless it was computed before the data was there. */
function serverMemo<T>(fn: () => T): () => T {
  const runs = new Runs()
  let value!: T
  let isOpen = false
  const compute = (): void => {
    const outer = asking
    const own = (asking = { isOpen: false })
    runs.end()
    try {
      value = runUntracked(() => runs.run(fn))
    } finally {
      asking = outer
      ;({ isOpen } = own)
      if (isOpen) noteOpen()
    }
  }
  compute()
  runAtEnd(() => runs.end())

  return () => {
    noteRead()
    if (isOpen) compute()

    return value
  }
}

/**
 * Solid's `createMemo`: a value made of others. It is computed now and on every change, also when nobody reads it. `fn` gets
 * its last value.
 */
export function createMemo<T>(
  fn: ((prev: T) => T) | ((prev?: T) => T) | (() => T),
  initialValue?: T,
  { equals = equalFn }: CreateSignalOptions<T> = {},
): () => T {
  const next = fn as (prev?: T) => T
  if (_requestOwner()) return serverMemo(() => next(initialValue))
  const runs = new Runs()
  const showError = useContext(ErrorBoundaryContext)
  let value = initialValue
  /** Another object for its readers when it is another value. */
  let answer: object | undefined
  let failed: { error: unknown } | undefined
  let isEnded = false
  // Its value stays, and the `<ErrorBoundary>` around the memo shows the error.
  const report = (error: unknown): void => {
    if (!isEnded && !showError?.(error)) _errorHandler(error)
  }
  // With `equals` it is computed on every change, and what reads it only runs when the answer is another one.
  const made = computed(
    () => {
      runs.end()
      try {
        const now = runs.run(() => next(value))
        if (answer && equals && equals(value as T, now)) return answer
        value = now
        answer = {}
      } catch (error) {
        if (answer) _reportLater(() => report(error))
        else failed = { error }
      }

      return answer
    },
    { equals: Object.is },
  )
  const end = (): void => {
    isEnded = true
    made.dispose()
    runs.end()
  }
  runUntracked(made)
  if (failed) {
    end()
    throw (failed as { error: unknown }).error
  }
  runAtEnd(end)

  return () => {
    noteRead()
    made()

    return value as T
  }
}

// ─── What runs now ───────────────────────────────────────────────────────────

/** An effect reads what the page does not show. */
export const isReadByEffect = (): boolean => currentOwner()?.isQuiet === true

/** Solid's `getListener`: what follows the signals that are read now, or `null`. */
export const getListener = (): (() => void) | null => _t.e

/** Solid's `onCleanup`: `fn` runs before the next run of the effect or memo around it, or when its owner ends. */
export function onCleanup(fn: () => void): void {
  if (!runAtEnd(fn, true)) endWithRun(fn)
}
