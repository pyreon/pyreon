import { type Effect, isServer, runUntracked, signal } from '@pyreon/reactivity'
import { _effectOwned, _errorHandler, _lasting } from '@pyreon/reactivity/internal'
import { onHookCleanup } from './lifecycle'

export interface UseInfiniteScrollOptions {
  /** Distance from bottom (px) to trigger load. Default: 100 */
  threshold?: number
  /** Whether loading is in progress (prevents duplicate calls). */
  pending?: () => boolean
  /** Whether there's more data to load. Default: true */
  hasMore?: () => boolean
  /** Scroll direction. Default: "down" */
  direction?: 'up' | 'down'
}

export interface UseInfiniteScrollResult {
  /** Attach to the scroll container element. */
  ref: (el: HTMLElement | null) => void
  /** Whether the sentinel is currently visible. */
  triggered: () => boolean
}

/**
 * Signal-driven infinite scroll using IntersectionObserver.
 * Calls `onLoadMore` when the user scrolls near the end of the container.
 *
 * When it throws or its promise rejects, the error goes where the error of an
 * effect goes (`registerErrorHandler`), once, and the next scroll near the end
 * tries again.
 *
 * @example
 * ```tsx
 * const items = signal<Item[]>([])
 * const hasMore = signal(true)
 *
 * const { ref } = useInfiniteScroll(async () => {
 *   const next = await fetchMore()
 *   items.update(prev => [...prev, ...next])
 *   hasMore.set(next.length > 0)
 * }, { hasMore })
 *
 * <div ref={ref} style={{ overflowY: "auto", height: "400px" }}>
 *   <For each={items()} by={i => i.id}>
 *     {item => <div>{item.name}</div>}
 *   </For>
 * </div>
 * ```
 */
export function useInfiniteScroll(
  onLoadMore: () => void | Promise<void>,
  options?: UseInfiniteScrollOptions,
): UseInfiniteScrollResult {
  return _lasting(useInfiniteScroll, { onLoadMore, options }, makeInfiniteScroll)
}

/** The invisible element at the end of the list that the observer watches. */
function createSentinel(list: HTMLElement): HTMLDivElement {
  const sentinel = list.ownerDocument.createElement('div')
  sentinel.style.height = '1px'
  sentinel.style.width = '100%'
  sentinel.style.pointerEvents = 'none'
  sentinel.setAttribute('aria-hidden', 'true')

  return sentinel
}

function makeInfiniteScroll(
  now: () => { onLoadMore: () => void | Promise<void>; options: UseInfiniteScrollOptions | undefined },
): UseInfiniteScrollResult {
  const triggered = signal(false)
  let observer: IntersectionObserver | null = null
  let sentinel: HTMLDivElement | null = null
  let containerEl: HTMLElement | null = null
  let loadingWatch: Effect | null = null

  // True while a promise returned by `onLoadMore` is pending. Without it an
  // intersection callback arriving mid-load (a resize, a re-observe) started a
  // second, concurrent load of the same page.
  let inFlight = false

  // True from a load that failed until there is a reason to try again: a scroll,
  // the end that comes back into view, or a load that the app starts itself.
  let hasFailed = false

  // An IntersectionObserver only reports CHANGES. When a page lands but does
  // not fill the container, the sentinel is still visible — no change — so no
  // further callback ever arrives and the list stalls after the first page.
  // Re-observing asks for a fresh report of the current state.
  const recheck = () => {
    if (observer && sentinel && triggered.peek()) {
      observer.unobserve(sentinel)
      observer.observe(sentinel)
    }
  }

  const retry = () => {
    hasFailed = false
    recheck()
  }

  // A failed load must not retry in a tight loop, and the sentinel can stay in
  // view, so the observer has nothing to report. The user scrolls to try again.
  const failed = (error: unknown) => {
    inFlight = false
    hasFailed = true
    containerEl?.addEventListener('scroll', retry, { once: true, passive: true })
    _errorHandler(error)
  }

  const handleIntersect = (entries: IntersectionObserverEntry[]) => {
    const entry = entries[0]
    if (!entry) return

    triggered.set(entry.isIntersecting)

    if (!entry.isIntersecting) hasFailed = false
    else {
      if (inFlight || hasFailed) return
      const { onLoadMore, options } = now()
      if (options?.pending?.()) return
      if (options?.hasMore && !options.hasMore()) return
      try {
        const result = onLoadMore()
        if (result && typeof (result as Promise<void>).then === 'function') {
          inFlight = true
          void (result as Promise<void>).then(() => {
            inFlight = false
            recheck()
          }, failed)
        }
      } catch (error) {
        failed(error)
      }
    }
  }

  const setup = (el: HTMLElement) => {
    // Defensive: ref callbacks only fire in the browser, but the early
    // return makes the SSR-safety contract explicit (and silences SSR
    // lint rules that can't trace `setup` → `ref` → DOM-mount).
    if (isServer || typeof IntersectionObserver === 'undefined') return
    cleanup()
    containerEl = el
    const { threshold = 100, direction = 'down' } = runUntracked(now).options ?? {}

    sentinel = createSentinel(el)

    if (direction === 'down') {
      el.appendChild(sentinel)
    } else {
      el.insertBefore(sentinel, el.firstChild)
    }

    observer = new IntersectionObserver(handleIntersect, {
      root: el,
      rootMargin:
        direction === 'down' ? `0px 0px ${threshold}px 0px` : `${threshold}px 0px 0px 0px`,
      threshold: 0,
    })
    observer.observe(sentinel)

    // A synchronous `onLoadMore` that drives a `pending` signal finishes when
    // that signal returns to false — re-check then, for the same stall. It
    // ends with the container, not with the run of a body that attaches it.
    let was = false
    loadingWatch = runUntracked(() =>
      _effectOwned(() => {
        const is = now().options?.pending?.() ?? false
        if (is) hasFailed = false
        else if (was) runUntracked(recheck)
        was = is
      }),
    )
  }

  const cleanup = () => {
    containerEl?.removeEventListener('scroll', retry)
    hasFailed = false
    loadingWatch?.dispose()
    loadingWatch = null
    if (observer) {
      observer.disconnect()
      observer = null
    }
    sentinel?.remove()
    sentinel = null
    containerEl = null
  }

  const ref = (el: HTMLElement | null) => {
    if (el) setup(el)
    else cleanup()
  }

  onHookCleanup(cleanup)

  return { ref, triggered }
}
