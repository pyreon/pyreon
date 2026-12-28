/**
 * `<Async>` — render one of pending / error / empty / data from any
 * async-shaped source, instead of hand-writing the guard chain at every data
 * boundary.
 *
 * The `of` prop is structural, not a dependency: anything exposing `pending` /
 * `error` / `data` accessors satisfies it, so `@pyreon/query` results and
 * hand-rolled sources all work without `@pyreon/core` importing any of them.
 */

import { computed } from '@pyreon/reactivity'
import type { Props, VNode, VNodeChild, VNodeChildAtom } from './types'

/**
 * An async source: what `<Async>` reads, and the shape every Pyreon source has
 * (`useQuery`, `useInfiniteQuery` and `useQueries` of `@pyreon/query`).
 */
export interface AsyncLike<T> {
  /** True while a load is on its way. */
  pending: () => boolean
  /**
   * What the last load failed with, or `undefined` when nothing failed.
   *
   * A source must report EVERY failure here. One that came without a reason
   * (`Promise.reject()`) is reported as an `Error` of the source's own: with
   * no data, no error and nothing pending, a reader is told there is nothing
   * to show. `null` is read as `undefined`.
   */
  error: () => unknown
  /** The data, or `undefined` until there is some. A failed reload keeps it. */
  data: () => T | undefined
}

/** What `of` takes: one source, or several that are shown together. */
export type AsyncSources = AsyncLike<unknown> | readonly AsyncLike<unknown>[]

type DataAccessor<S> = S extends AsyncLike<unknown> ? () => NonNullable<ReturnType<S['data']>> : never

/**
 * The arguments of `children`: one data accessor per source, in the order of `of`.
 * One source is asked first and as a tuple, so an untyped source (`any`) counts as one.
 */
export type AsyncAccessors<S extends AsyncSources> = [S] extends [AsyncLike<unknown>]
  ? [data: DataAccessor<S>]
  : S extends readonly AsyncLike<unknown>[]
    ? { -readonly [K in keyof S]: DataAccessor<S[K]> }
    : [data: DataAccessor<S>]

export interface AsyncProps<S extends AsyncSources> extends Props {
  /**
   * The async source to render, or an array of sources. With an array, the
   * content shows once every source has data.
   */
  of: S
  /** Rendered while a source is pending and has no data yet. Defaults to nothing. */
  pending?: VNodeChild
  /**
   * Rendered when a source failed and has no data. When a later reload fails,
   * the content stays: read `error()` of the source to mention it.
   *
   * There is no default: an error thrown from a reactive re-run is NOT caught
   * by `<ErrorBoundary>` (only a throw during the initial mount is), so
   * rethrowing here would escape as an unhandled error on exactly the common
   * case — a request that fails after mount. Omitting `error` renders nothing
   * and warns once in development.
   */
  error?: (error: unknown) => VNodeChild
  /**
   * Rendered when there is nothing to show: a source resolved to `null` or
   * `undefined`, or every source is an empty array. An array with something
   * in it is data, also when that is only empty arrays: a week without events.
   *
   * When omitted, an empty array is passed to `children` instead, so a list
   * that renders its own empty state keeps working. Only `null`/`undefined`
   * renders nothing, because there is no value to hand to `children`.
   */
  empty?: VNodeChild
  /**
   * Builds the content. It gets one accessor per source, and the accessor
   * never returns `null` or `undefined`.
   *
   * Read the accessor inside the JSX: the content is then built once and
   * updates in place when new data arrives.
   */
  children: (...data: AsyncAccessors<S>) => VNodeChild
}

let warnedMissingError = false

/** Development only: the data passed instead of its source reads as a source with no accessors. */
function checkSources(sources: readonly unknown[]): void {
  for (const source of sources) {
    const { pending, error, data } = (source ?? {}) as Partial<AsyncLike<unknown>>
    if ([pending, error, data].every((read) => typeof read === 'function')) continue
    throw new Error(
      `[Pyreon] <Async> got ${source == null ? String(source) : `a value of type ${typeof source}`} in \`of\`, which is not an async source. ` +
        '`of` takes the source itself, with its pending, error and data accessors, or an array of sources. ' +
        'Write `of={todos}`, not `of={todos.data()}`.',
    )
  }
}

const isEmptyList = (value: unknown): boolean => Array.isArray(value) && value.length === 0

/**
 * @example
 * <Async of={todos} pending="Loading…" error={() => <p>Not loaded.</p>} empty="No todos yet.">
 *   {(rows) => <For each={rows} by={(row) => row.id}>{(row) => <li>{row.title}</li>}</For>}
 * </Async>
 */
export function Async<const S extends AsyncSources>(props: AsyncProps<S>): VNode | null {
  const sources = (): readonly AsyncLike<unknown>[] => {
    const of: AsyncSources = props.of

    return Array.isArray(of) ? of : [of as AsyncLike<unknown>]
  }
  if (process.env.NODE_ENV !== 'production') checkSources(sources())
  // What each source had when the content was built.
  let shown: unknown[] = []

  // Which of the four to show; a failed source stands for `error`. A computed,
  // so new data does not run the accessor below again and the content stays.
  const state = computed((): AsyncLike<unknown> | 'pending' | 'empty' | 'data' => {
    const list = sources()
    // Asked before the data of the others: a page carries the data that was read,
    // and this one shows none of it yet.
    const stopped = list.filter((source) => (source.error() != null || source.pending()) && source.data() == null)
    if (stopped.length > 0) return stopped.find((source) => source.error() != null) ?? 'pending'

    const data = list.map((source) => source.data())
    if (data.some((value) => value == null)) return 'empty'
    if (props.empty !== undefined && data.every(isEmptyList)) return 'empty'
    shown = data

    return 'data'
  })

  // The content can run once more while it is being taken down: its source has no
  // data any more, or `of` has other sources by now. So an accessor stays with
  // the source it was made for, and with the last data of that.
  const accessor = (source: AsyncLike<unknown>, i: number) => {
    let last = shown[i]

    return (): unknown => (last = (state() === 'data' ? source.data() : undefined) ?? last)
  }

  // Returns a reactive accessor; the renderer unwraps it at mount time — the
  // same shape `Show` uses.
  return ((): VNodeChildAtom => {
    const now = state()
    if (now === 'data') {
      return props.children(...(sources().map(accessor) as AsyncAccessors<S>)) as VNodeChildAtom
    }
    if (now === 'pending') return (props.pending ?? null) as VNodeChildAtom
    if (now === 'empty') return (props.empty ?? null) as VNodeChildAtom

    const err = now.error()
    if (props.error) return props.error(err) as VNodeChildAtom
    if (process.env.NODE_ENV !== 'production' && !warnedMissingError) {
      warnedMissingError = true
      console.warn(
        '[Pyreon] <Async> received an error but has no `error` prop, so nothing ' +
          'was rendered. Pass `error={(e) => …}` to display it. ' +
          '(<ErrorBoundary> cannot catch this — a reactive re-run throws outside its reach.)',
        err,
      )
    }

    return null
  }) as unknown as VNode
}

/** Test-only: reset the once-per-process missing-`error` warning. */
export function _resetAsyncWarning(): void {
  warnedMissingError = false
}
