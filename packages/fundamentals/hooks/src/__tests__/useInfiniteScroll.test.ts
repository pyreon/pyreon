import { signal } from '@pyreon/reactivity'
import { registerErrorHandler } from '@pyreon/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useInfiniteScroll } from '../useInfiniteScroll'

describe('useInfiniteScroll', () => {
  it('returns ref and triggered signal', () => {
    const { ref, triggered } = useInfiniteScroll(vi.fn())
    expect(typeof ref).toBe('function')
    expect(triggered()).toBe(false)
  })

  it('creates sentinel element when ref is called with element', () => {
    const { ref } = useInfiniteScroll(vi.fn())
    const container = document.createElement('div')
    ref(container)

    // Sentinel should be appended to container
    expect(container.children.length).toBe(1)
    const sentinel = container.children[0]!
    expect(sentinel.getAttribute('aria-hidden')).toBe('true')
  })

  it('removes sentinel when ref is called with null', () => {
    const { ref } = useInfiniteScroll(vi.fn())
    const container = document.createElement('div')
    ref(container)
    expect(container.children.length).toBe(1)

    ref(null)
    // Sentinel should be removed
    expect(container.children.length).toBe(0)
  })

  it('inserts sentinel at top when direction is up', () => {
    const { ref } = useInfiniteScroll(vi.fn(), { direction: 'up' })
    const container = document.createElement('div')
    const existing = document.createElement('div')
    existing.textContent = 'content'
    container.appendChild(existing)

    ref(container)
    // Sentinel should be first child
    expect(container.children[0]!.getAttribute('aria-hidden')).toBe('true')
    expect(container.children[1]).toBe(existing)
  })

  it('cleans up on re-ref', () => {
    const { ref } = useInfiniteScroll(vi.fn())
    const container1 = document.createElement('div')
    const container2 = document.createElement('div')

    ref(container1)
    expect(container1.children.length).toBe(1)

    ref(container2)
    expect(container2.children.length).toBe(1)
  })

  it('handleIntersect fires onLoadMore + updates triggered when sentinel intersects', () => {
    let captured: ((entries: IntersectionObserverEntry[]) => void) | null = null
    const RealIO = globalThis.IntersectionObserver
    globalThis.IntersectionObserver = class MockIO {
      constructor(cb: (entries: IntersectionObserverEntry[]) => void) {
        captured = cb
      }

      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver

    try {
      const onLoadMore = vi.fn()
      const { ref, triggered } = useInfiniteScroll(onLoadMore)
      ref(document.createElement('div'))
      expect(captured).not.toBeNull()

      captured!([{ isIntersecting: true } as IntersectionObserverEntry])
      expect(triggered()).toBe(true)
      expect(onLoadMore).toHaveBeenCalledTimes(1)

      captured!([{ isIntersecting: false } as IntersectionObserverEntry])
      expect(triggered()).toBe(false)
      expect(onLoadMore).toHaveBeenCalledTimes(1)

      // Empty entries → early return.
      captured!([])
      expect(onLoadMore).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.IntersectionObserver = RealIO
    }
  })

  it('skips onLoadMore when loading() is true or hasMore() is false', () => {
    let captured: ((entries: IntersectionObserverEntry[]) => void) | null = null
    const RealIO = globalThis.IntersectionObserver
    globalThis.IntersectionObserver = class MockIO {
      constructor(cb: (entries: IntersectionObserverEntry[]) => void) {
        captured = cb
      }

      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver

    try {
      const onLoadMore = vi.fn()
      const { ref } = useInfiniteScroll(onLoadMore, { pending: () => true })
      ref(document.createElement('div'))
      captured!([{ isIntersecting: true } as IntersectionObserverEntry])
      expect(onLoadMore).not.toHaveBeenCalled()

      const onLoadMore2 = vi.fn()
      const { ref: ref2 } = useInfiniteScroll(onLoadMore2, { hasMore: () => false })
      ref2(document.createElement('div'))
      captured!([{ isIntersecting: true } as IntersectionObserverEntry])
      expect(onLoadMore2).not.toHaveBeenCalled()
    } finally {
      globalThis.IntersectionObserver = RealIO
    }
  })
})

describe('useInfiniteScroll when a load fails', () => {
  /** Whether the end of the list is in view, and the observer that tells it, like a browser: at `observe()` and at a change. */
  let isInView: boolean
  let report: () => void
  let errors: unknown[]
  let unregister: () => void
  /** The reports that are on their way. */
  let waiting: Set<ReturnType<typeof setTimeout>>

  /** Until no report is on its way, however busy the machine is. The limit ends a hook that asks again and again. */
  async function settle() {
    for (let turn = 0; turn < 20; turn++) {
      await new Promise((done) => setTimeout(done))
      if (waiting.size === 0) return
    }
  }

  beforeEach(() => {
    isInView = true
    errors = []
    waiting = new Set()
    unregister = registerErrorHandler(({ error }) => void errors.push(error))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        private readonly report: () => void
        private readonly own = new Set<ReturnType<typeof setTimeout>>()

        constructor(tell: (entries: { isIntersecting: boolean }[]) => void) {
          this.report = () => tell([{ isIntersecting: isInView }])
          report = this.report
        }

        observe() {
          const id = setTimeout(() => {
            waiting.delete(id)
            this.report()
          })
          waiting.add(id)
          this.own.add(id)
        }

        unobserve() {}

        // Nothing arrives after the end, as in Chromium, Firefox and WebKit. A late report would load a page of a
        // list that is gone, and count its error in the next test.
        disconnect() {
          for (const id of this.own) {
            clearTimeout(id)
            waiting.delete(id)
          }
        }
      },
    )
  })
  afterEach(() => {
    unregister()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  /** A list whose load drives `pending` itself, as an app does that shows a spinner, and fails as long as `isOffline`. */
  function list() {
    const state = { calls: 0, isOffline: true }
    const pending = signal(false)
    const hasMore = signal(true)
    const load = async () => {
      state.calls++
      pending.set(true)
      try {
        await Promise.resolve()
        if (state.isOffline) throw new Error('offline')
        if (state.calls > 3) hasMore.set(false)
      } finally {
        pending.set(false)
      }
    }
    const el = document.createElement('div')
    const { ref } = useInfiniteScroll(load, { pending, hasMore })
    ref(el)

    return { state, load, ref, el }
  }

  it('a load that drives `pending` is not asked for again until the user scrolls', async () => {
    const { state, el, ref } = list()
    await settle()
    expect([state.calls, errors.length]).toEqual([1, 1])
    el.dispatchEvent(new Event('scroll'))
    await settle()
    expect([state.calls, errors.length]).toEqual([2, 2])
    ref(null)
  })

  it('it is asked for again when the end of the list comes back into view', async () => {
    const { state, ref } = list()
    await settle()
    isInView = false
    report()
    isInView = true
    report()
    await settle()
    expect([state.calls, errors.length]).toEqual([2, 2])
    ref(null)
  })

  it('after a load that the app starts itself, with a button for example, the list fills up again', async () => {
    const { state, load, ref } = list()
    await settle()
    state.isOffline = false
    await load()
    await settle()
    // The button, and then the hook until there is no more.
    expect([state.calls, errors.length]).toEqual([4, 1])
    ref(null)
  })

  it('a function that throws is reported once too, and the next scroll tries again', async () => {
    const load = vi.fn(() => {
      throw new Error('offline')
    })
    const el = document.createElement('div')
    const { ref } = useInfiniteScroll(load)
    ref(el)
    await settle()
    report()
    expect([load.mock.calls.length, errors.length]).toEqual([1, 1])
    el.dispatchEvent(new Event('scroll'))
    await settle()
    expect([load.mock.calls.length, errors.length]).toEqual([2, 2])
    ref(null)
  })

  it('another container starts without the failure of the one before', async () => {
    const { state, ref } = list()
    await settle()
    ref(null)
    ref(document.createElement('div'))
    await settle()
    expect(state.calls).toBe(2)
    ref(null)
  })
})
