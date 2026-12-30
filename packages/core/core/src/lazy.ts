import { _appComponent } from './app-component'
import { nativeCompat } from './compat-marker'
import { batch, runUntracked, signal } from '@pyreon/reactivity'
import { h } from './h'
import { _loadOutsideRequest } from './load-outside-request'
import { useContext } from './context'
import { type LazyComponent, SuspenseBoundaryContext } from './suspense'
import type { ComponentFn, ExtractProps, Props, VNodeChild } from './types'

/** What `lazy()` returns: the component, plus `preload()` to start the load early. */
export type PreloadableLazyComponent<P extends object = Props> = LazyComponent<P> & {
  /**
   * Start loading the chunk now instead of at first render, e.g. on hover or
   * once the page is idle. Resolves once the load has settled (loaded or
   * failed; never rejects). Calling it again while a load is in flight, or
   * after it succeeded, returns the same promise; after a failure that a
   * render has already reported, it starts a new attempt.
   */
  preload: () => Promise<void>
}

/**
 * Stands where a lazy whose chunk failed AFTER it mounted was: its setup
 * throws, so the error reaches the nearest `<ErrorBoundary>` exactly like any
 * component that throws while mounting. A throw from the render accessor
 * itself would surface as an effect error instead.
 */
function LazyLoadError(props: { error: Error }): VNodeChild {
  throw props.error
}

/**
 * Wrap a dynamic import for code splitting.
 *
 * The chunk is requested on FIRST USE, not when `lazy()` is called: the first
 * render, the `<Suspense>` / SSR / hydration probes (`__loading` / `__load`), or
 * an explicit `preload()`. A module-level `lazy()` for a component that only
 * renders in some states therefore downloads nothing until it does.
 *
 * A failed load is RETRIED. The failure is reported once: the render that
 * sees it throws, so the nearest `<ErrorBoundary>` shows its fallback. The
 * next use after that (the boundary's `reset()` rendering it again, a later
 * mount, another server request, `preload()`) calls `load()` again, so a
 * dropped request does not leave the component broken until a full reload. A
 * chunk a deploy removed keeps failing: its hashed URL needs a page reload.
 *
 * In the browser one failed load is one failure for every place on the page
 * that waited for it: each throws it, and none of those renders loads again.
 *
 * Loading on first use means a lazy first rendered inside another lazy's chunk
 * starts loading only after that chunk renders; `preload()` it to load both
 * at once.
 */
export function lazy<C extends ComponentFn<any>>(
  load: () => Promise<{ default: C }>,
): PreloadableLazyComponent<ExtractProps<C>>
export function lazy<P extends object>(
  load: () => Promise<{ default: ComponentFn<P> }>,
): PreloadableLazyComponent<P>
export function lazy<P extends object>(
  load: () => Promise<{ default: ComponentFn<P> }>,
): PreloadableLazyComponent<P> {
  const loaded = signal<ComponentFn<P> | null>(null)
  // One record per failed attempt. A new object each time, so a retry that
  // rejects with the SAME error object (a chunk whose top-level code throws
  // re-imports to the same error) still notifies the readers — a boundary
  // that reset() and is waiting on this lazy shows the error again instead of
  // staying blank. The error itself keeps its identity.
  const failure = signal<{ readonly error: Error } | null>(null)
  // The current (or last) attempt. Settles, never rejects, once the chunk has
  // loaded OR failed — the failure is surfaced by a render throwing, not by
  // this promise. The SSR renderers WAIT on it instead of rendering a
  // still-loading wrapper as nothing (see `__load`), and hydration DEFERS a
  // still-loading lazy's server range until it settles.
  let attempt: Promise<void> | null = null
  // A load is in flight. Not reactive: it only changes together with a signal
  // write (a settle) or before anything has read the new attempt's state.
  let inFlight = false
  // The failure record a render has already thrown. Holding it, rather than
  // the signal, as "reported" is what makes the NEXT use retry while the render
  // that first meets a failure still throws it — on the server too, where the
  // render right after `await __load()` must throw rather than start over. It
  // is the record, not the error, so a retry failing with the same error
  // object counts as a new, unreported failure.
  let reported: { readonly error: Error } | null = null

  const start = (): Promise<void> => {
    if (attempt !== null && (inFlight || loaded.peek() !== null)) return attempt
    const failed = failure.peek()
    // A failure nobody has thrown yet is kept for the render that will throw it.
    if (attempt !== null && failed !== null && failed !== reported) return attempt
    inFlight = true
    // The previous failure stays in `failure` until this attempt settles, so a
    // render already showing it is not re-run mid-mount by a write here; every
    // reader treats a failure as current only while nothing is in flight.
    // Untracked: `start` runs inside the `<Suspense>` accessor (via
    // `__loading`), and a signal the loader happens to read must not make that
    // accessor re-run.
    let pending: Promise<{ default: ComponentFn<P> }>
    try {
      pending = runUntracked(() => _loadOutsideRequest(load))
    } catch (e) {
      // A loader that throws synchronously fails this attempt like a
      // rejection, instead of leaving it marked in flight forever.
      pending = Promise.reject(e)
    }
    attempt = pending.then(
      (m) => {
        inFlight = false
        reported = null
        batch(() => {
          failure.set(null)
          loaded.set(m.default)
        })
      },
      (e: unknown) => {
        inFlight = false
        failure.set({ error: e instanceof Error ? e : new Error(String(e)) })
      },
    )

    return attempt
  }

  /** The failure to report now, or `null` (none, or a retry is in flight). */
  const currentFailure = (): { readonly error: Error } | null => {
    const f = failure()
    return f !== null && !inFlight ? f : null
  }

  const wrapper = nativeCompat((props: P) => {
    const settled = start()
    // Already failed at setup: throw synchronously, so a `<Suspense>` /
    // `<ErrorBoundary>` / `renderToString` sees it the way it sees any
    // component that throws while rendering.
    const failed = currentFailure()
    if (failed) {
      reported = failed
      throw failed.error
    }
    // Still loading below a `<Suspense>`: register with the NEAREST boundary,
    // wherever it is above — not only as its direct child — so it shows its
    // fallback until this chunk lands (the React / Vue model).
    if (loaded() === null) useContext(SuspenseBoundaryContext)?.register(settled)
    // Otherwise render REACTIVELY. A component body runs once, so reading
    // `loaded()` here (as this used to) rendered a lazy mounted while its chunk
    // was loading as nothing FOREVER — only a `<Suspense>` re-running its own
    // accessor ever showed it. The accessor also gives the output a stable
    // server range (`<!--$-->…<!--/$-->`) whatever the chunk renders, which is
    // what lets hydration keep that range while the client chunk is loading.
    return () => {
      const now = currentFailure()
      if (now) {
        reported = now
        return h(LazyLoadError, { error: now.error })
      }
      const comp = loaded()

      return comp ? h(_appComponent(comp as ComponentFn), props as Props) : null
    }
  }) as PreloadableLazyComponent<P>

  // The `<Suspense>`, SSR and hydration probes are a use: each starts the load
  // (or the retry of a reported failure) before answering, so a `<Suspense>`
  // whose direct child is this lazy shows its fallback AND gets the chunk.
  wrapper.__loading = () => {
    start()
    return loaded() === null && currentFailure() === null
  }
  // Several boundaries can hold this lazy. The first to render its failure
  // reports it, and to the others a reported failure would look like one to
  // retry: they would load again because the load failed, without end. So each
  // remembers which failure it was told, and only a render that follows its own
  // one is a new use.
  wrapper.__view = () => {
    let told: { readonly error: Error } | null | undefined

    return () => {
      const last = failure.peek()
      const isNews = told !== undefined && last !== told && last !== null && !inFlight
      if (!isNews) start()
      told ??= null
      if (loaded() !== null) return null
      const failed = currentFailure()
      if (failed === null) return true
      told = reported = failed

      return h(LazyLoadError, { error: failed.error })
    }
  }
  wrapper.__load = start
  wrapper.preload = start

  return wrapper
}
