import { beforeEach, describe, expect, it, vi } from 'vitest'

let mountCallbacks: Array<() => unknown> = []
let unmountCallbacks: Array<() => void> = []

vi.mock('@pyreon/core', () => ({
  onMount: (fn: () => unknown) => {
    mountCallbacks.push(fn)
  },
  onUnmount: (fn: () => void) => {
    unmountCallbacks.push(fn)
  },
}))

import { useElementSize } from '../useElementSize'

describe('useElementSize', () => {
  let resizeCallback: ((entries: ResizeObserverEntry[]) => void) | undefined
  let observeSpy: ReturnType<typeof vi.fn>
  let disconnectSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    mountCallbacks = []
    unmountCallbacks = []
    resizeCallback = undefined
    observeSpy = vi.fn()
    disconnectSpy = vi.fn()

    globalThis.ResizeObserver = vi.fn(function (this: unknown, cb: ResizeObserverCallback) {
      resizeCallback = cb as (entries: ResizeObserverEntry[]) => void
      return {
        observe: observeSpy,
        unobserve: vi.fn(),
        disconnect: disconnectSpy,
      }
    }) as unknown as typeof ResizeObserver
  })

  it('returns initial size of 0x0', () => {
    const size = useElementSize(() => null)
    expect(size().width).toBe(0)
    expect(size().height).toBe(0)
  })

  it('is 0x0 after mount until the observer reports, whatever the border box is', () => {
    const el = document.createElement('div')
    const read = vi.spyOn(el, 'getBoundingClientRect')

    const size = useElementSize(() => el)
    mountCallbacks.forEach((cb) => {
      cb()
    })
    expect(size()).toEqual({ width: 0, height: 0 })
    expect(read).not.toHaveBeenCalled()

    resizeCallback?.([{ contentRect: { width: 200, height: 100 } } as unknown as ResizeObserverEntry])
    expect(size()).toEqual({ width: 200, height: 100 })
  })

  it('observes the element with ResizeObserver', () => {
    const el = document.createElement('div')

    useElementSize(() => el)
    mountCallbacks.forEach((cb) => {
      cb()
    })

    expect(observeSpy).toHaveBeenCalledWith(el, { box: 'content-box' })
  })

  it('updates size when ResizeObserver fires', () => {
    const el = document.createElement('div')

    const size = useElementSize(() => el)
    mountCallbacks.forEach((cb) => {
      cb()
    })

    // Simulate resize
    resizeCallback?.([
      {
        contentRect: { width: 300, height: 150 },
      } as unknown as ResizeObserverEntry,
    ])

    expect(size().width).toBe(300)
    expect(size().height).toBe(150)
  })

  it.each([
    ['horizontal-tb', { width: 240, height: 60 }],
    ['vertical-rl', { width: 60, height: 240 }],
    ['sideways-lr', { width: 60, height: 240 }],
  ])('gives the whole element with `border-box`, with text that runs %s', (writingMode, expected) => {
    const el = document.createElement('div')
    vi.stubGlobal('getComputedStyle', () => ({ writingMode }))
    const size = useElementSize(() => el, { box: 'border-box' })
    mountCallbacks.forEach((cb) => {
      cb()
    })
    expect(observeSpy).toHaveBeenCalledWith(el, { box: 'border-box' })
    resizeCallback?.([
      {
        borderBoxSize: [{ inlineSize: 240, blockSize: 60 }],
        contentRect: { width: 200, height: 40 },
      } as unknown as ResizeObserverEntry,
    ])
    expect(size()).toEqual(expected)
    vi.unstubAllGlobals()
  })

  it('does nothing on mount when element is null', () => {
    useElementSize(() => null)
    mountCallbacks.forEach((cb) => {
      cb()
    })

    expect(observeSpy).not.toHaveBeenCalled()
  })

  it('disconnects ResizeObserver on unmount', () => {
    const el = document.createElement('div')

    useElementSize(() => el)
    mountCallbacks.forEach((cb) => {
      cb()
    })
    unmountCallbacks.forEach((cb) => {
      cb()
    })

    expect(disconnectSpy).toHaveBeenCalled()
  })

  it('handles ResizeObserver callback with no entry', () => {
    const el = document.createElement('div')

    const size = useElementSize(() => el)
    mountCallbacks.forEach((cb) => {
      cb()
    })

    resizeCallback?.([{ contentRect: { width: 50, height: 25 } } as unknown as ResizeObserverEntry])
    // Empty entries array
    resizeCallback?.([])
    // Should keep the last measurement
    expect(size().width).toBe(50)
    expect(size().height).toBe(25)
  })
})
