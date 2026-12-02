import { batch, signal } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'
import type { Command } from './types'

/** The async source of a page: the function form of `children`, called with the query and an AbortSignal. */
export type SourceFn = (query: string, signal: AbortSignal) => readonly Command[] | Promise<readonly Command[]>

export interface Source {
  /**
   * The commands of the latest answer. Kept while a newer request is pending, so the list does not flicker; emptied when the
   * request for the current query fails, so rows answering an older query are never listed (or run) next to its error.
   */
  readonly results: Signal<readonly Command[]>
  /** `true` from the request until its answer (the debounce wait included). */
  readonly loading: Signal<boolean>
  readonly error: Signal<unknown>
  /** Ask for the results of `query`. Debounced unless `immediate`. A newer request supersedes (and aborts) an older one. */
  request(load: SourceFn, query: string, immediate: boolean): void
  /**
   * Ask again, at once, for the query whose request failed: the same source function and query, with a new ticket and a new
   * AbortSignal, so it is superseded (and aborted) by any later request like every other request. A synchronous answer
   * settles one task later, so the loading state shows (and is announced) in between. Returns `false` and does nothing
   * unless the latest request failed.
   */
  retry(): boolean
  /** Abort the pending request and drop the timer; the results stay, the error goes (it belonged to the request). */
  cancel(): void
  /** Cancel and forget the results and the error. */
  reset(): void
}

function asList(value: unknown): readonly Command[] {
  if (!Array.isArray(value)) throw new Error('[Pyreon] command: an async source (a function `children`) must return an array of commands, or a promise of one')

  return value as readonly Command[]
}

type Outcome = { ok: true; value: unknown } | { ok: false; error: unknown }

/**
 * Call a source and report its outcome exactly once, with whether it was reached synchronously. Never throws: a synchronous
 * throw, a `null`/`undefined` or other non-thenable answer (checked by the caller), a thenable whose `then` throws and a
 * rejection are all reported. The first outcome wins, as with a promise.
 */
function ask(load: SourceFn, query: string, signal: AbortSignal, report: (outcome: Outcome, synchronous: boolean) => void): void {
  let done = false
  let synchronous = true
  const once = (outcome: Outcome): void => {
    if (done) return
    done = true
    report(outcome, synchronous)
  }
  try {
    const answer: unknown = load(query, signal)
    const then = answer == null ? undefined : (answer as { then?: unknown }).then
    if (typeof then !== 'function') once({ ok: true, value: answer })
    else (then as PromiseLike<unknown>['then']).call(answer, (value: unknown) => once({ ok: true, value }), (error: unknown) => once({ ok: false, error }))
  } catch (error) {
    once({ ok: false, error })
  }
  synchronous = false
}

/**
 * Latest wins: every request takes a ticket; an answer is used only if its ticket is still the newest and its signal was not
 * aborted, so a slow earlier response can never overwrite a newer one. The previous request is aborted when a newer one
 * starts, and the timer and the request are released by `cancel`.
 */
export function createSource(debounceMs: number): Source {
  const results = signal<readonly Command[]>([])
  const loading = signal(false)
  const error = signal<unknown>(undefined)
  let ticket = 0
  let controller: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  /** The latest request, kept so a failed one can be asked again. Forgotten by `cancel` and `reset`. */
  let last: { load: SourceFn; query: string } | null = null

  function stop(): void {
    ticket++
    if (timer !== null) clearTimeout(timer)
    timer = null
    controller?.abort()
    controller = null
  }

  /**
   * The request for the current query failed: its error replaces the rows, which answered an older query. A failure with no
   * reason (`Promise.reject()`, `throw undefined`) is given one: `undefined` is how the source says "no error".
   */
  function fail(thrown: unknown): void {
    results.set([])
    error.set(thrown ?? new Error('[Pyreon] command: an async source failed without a reason (it threw or rejected with undefined or null); reject with an Error that says why'))
  }

  function settle(mine: number, answer: () => void): void {
    if (mine !== ticket) return
    batch(() => {
      try {
        answer()
      } catch (thrown) {
        fail(thrown)
      }
      loading.set(false)
    })
  }

  /**
   * Never throws and always ends in exactly one settle (or stays loading only while a real thenable is pending): every
   * failure `ask` reports clears the rows and sets `error`. `deferSync` (a retry): an outcome reached synchronously settles
   * one task later, through the timer that `stop` clears, so the loading state is observable in between and a repeated
   * failure is announced again instead of collapsing into the unchanged "Failed" it replaced.
   */
  function start(load: SourceFn, query: string, mine: number, deferSync: boolean): void {
    timer = null
    const own = new AbortController()
    controller = own
    ask(load, query, own.signal, (outcome, synchronous) => {
      if (!outcome.ok && own.signal.aborted) return
      const apply = (): void =>
        settle(mine, () => {
          if (!outcome.ok) return fail(outcome.error)
          results.set(asList(outcome.value))
          error.set(undefined)
        })
      if (!(synchronous && deferSync)) return apply()
      timer = setTimeout(() => {
        timer = null
        apply()
      }, 0)
    })
  }

  function request(load: SourceFn, query: string, immediate: boolean, retrying = false): void {
    stop()
    last = { load, query }
    const mine = ticket
    loading.set(true)
    error.set(undefined)
    if (immediate || debounceMs <= 0) start(load, query, mine, retrying)
    else timer = setTimeout(() => start(load, query, mine, false), debounceMs)
  }

  return {
    results,
    loading,
    error,
    request,
    retry() {
      if (last === null || error.peek() === undefined) return false
      request(last.load, last.query, true, true)

      return true
    },
    cancel() {
      stop()
      last = null
      batch(() => {
        loading.set(false)
        error.set(undefined)
      })
    },
    reset() {
      stop()
      last = null
      batch(() => {
        loading.set(false)
        results.set([])
        error.set(undefined)
      })
    },
  }
}
