// A scroll element that is DETACHED when the component mounts (Pyreon builds a template into an inert fragment and
// inserts it after `onMount` has run — the routed-page case) has `ownerDocument.defaultView === null`, so TanStack
// attaches no observers and the list renders zero rows. The hook re-attaches once the element is in the document.
// The real-Chromium proof (an actual inert document, real layout) is in `virtual.browser.test.tsx`; these cover the
// scheduling branches deterministically.
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useVirtualizer } from '../index'

let frames: FrameRequestCallback[] = []

const runFrame = (): void => {
  const queued = frames
  frames = []
  for (const cb of queued) cb(0)
}

beforeEach(() => {
  frames = []
  vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb)
    return frames.length
  })
})

afterEach(() => vi.restoreAllMocks())

function mountHook(el: HTMLElement) {
  let virtual!: ReturnType<typeof useVirtualizer<HTMLElement, HTMLElement>>
  const host = document.createElement('div')
  document.body.appendChild(host)
  const Comp = () => {
    virtual = useVirtualizer<HTMLElement, HTMLElement>(() => ({
      count: 100,
      getScrollElement: () => el,
      estimateSize: () => 20,
    }))

    return null
  }
  const unmount = mount(<Comp />, host)
  const willUpdate = vi.spyOn(virtual.instance, '_willUpdate')

  return {
    virtual,
    willUpdate,
    unmount: () => {
      unmount()
      host.remove()
    },
  }
}

const flushMicrotasks = (): Promise<void> => new Promise((r) => queueMicrotask(r))

describe('a scroll element detached at mount', () => {
  it('re-attaches once it is connected, without warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const el = document.createElement('div')
    const { willUpdate, unmount } = mountHook(el)
    await flushMicrotasks() // still detached -> schedules a frame
    expect(frames.length).toBe(1)
    expect(willUpdate).not.toHaveBeenCalled()
    document.body.appendChild(el)
    runFrame()
    expect(willUpdate).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls.some((c) => String(c[0]).includes('still detached'))).toBe(false)
    el.remove()
    unmount()
  })

  it('keeps waiting frame by frame while detached, then warns once and stops', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const el = document.createElement('div')
    const { unmount } = mountHook(el)
    await flushMicrotasks()
    for (let i = 0; i < 70; i++) runFrame()
    expect(frames.length).toBe(0)
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('still detached')).length).toBe(1)
    unmount()
  })

  it('stops waiting when the component unmounts first', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const el = document.createElement('div')
    const { willUpdate, unmount } = mountHook(el)
    await flushMicrotasks()
    expect(frames.length).toBe(1)
    unmount()
    document.body.appendChild(el)
    runFrame()
    expect(willUpdate).not.toHaveBeenCalled()
    expect(warn.mock.calls.some((c) => String(c[0]).includes('still detached'))).toBe(false)
    el.remove()
  })

  it('does not schedule anything for an element that is already connected', async () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const { unmount } = mountHook(el)
    await flushMicrotasks()
    expect(frames.length).toBe(0)
    el.remove()
    unmount()
  })
})

// A `ref` of a parent has run before `onMount`, but the element can also come later, with content that is shown later.
// What the hook says about it is only worth reading when it is said about a list that really stays empty.
describe('a scroll element missing at mount', () => {
  type El = HTMLElement | null | undefined

  /** A list whose PARENT owns the scroll container; `write` is that parent's `ref`. */
  function mountList(getScrollElement: () => El, write: (el: El) => void) {
    let virtual!: ReturnType<typeof useVirtualizer<HTMLElement, HTMLElement>>
    const Rows = () => {
      virtual = useVirtualizer<HTMLElement, HTMLElement>(() => ({
        count: 100,
        getScrollElement: getScrollElement as () => HTMLElement | null,
        estimateSize: () => 20,
      }))

      return <div>{() => virtual.virtualItems().map((row) => <p key={String(row.key)}>{row.index}</p>)}</div>
    }
    const host = document.createElement('div')
    document.body.appendChild(host)
    const box = (el: HTMLElement | null): void => {
      // happy-dom has no layout: give the container the height the rows are counted from.
      if (el) Object.defineProperty(el, 'clientHeight', { configurable: true, value: 100 })
      write(el)
    }
    const unmount = mount(<div ref={box}><Rows /></div>, host)

    return {
      virtual,
      rows: () => host.querySelectorAll('p').length,
      unmount: () => {
        unmount()
        host.remove()
      },
    }
  }

  const spies = () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    return { error, warnings: () => warn.mock.calls.filter((c) => String(c[0]).includes('returned null')).length }
  }

  it("a signal that the parent's ref writes: the rows are there and nothing is reported", async () => {
    const { error, warnings } = spies()
    const box = signal<El>(null)
    const list = mountList(() => box(), (el) => box.set(el))
    expect(list.rows()).toBeGreaterThan(0)
    // The write of the signal has attached the list: it does not start over a moment later.
    const again = vi.spyOn(list.virtual.instance, '_willUpdate')
    await flushMicrotasks()
    for (let i = 0; i < 70; i++) runFrame()
    expect(again).not.toHaveBeenCalled()
    expect(warnings()).toBe(0)
    expect(error).not.toHaveBeenCalled()
    list.unmount()
  })

  it.each([['null', null], ['undefined', undefined]])("a plain variable (%s) that the parent's ref writes: the list finds the element by itself", async (_, start) => {
    const { error, warnings } = spies()
    let box: El = start
    const list = mountList(() => box, (el) => {
      box = el
    })
    await flushMicrotasks()
    expect(list.rows()).toBeGreaterThan(0)
    expect(frames.length).toBe(0)
    expect(warnings()).toBe(0)
    expect(error).not.toHaveBeenCalled()
    list.unmount()
  })

  it('a container that comes some frames later: the rows come with it and nothing is reported', async () => {
    const { warnings } = spies()
    let own: El
    let box: El
    const list = mountList(() => box, (el) => {
      own = el
    })
    await flushMicrotasks()
    for (let i = 0; i < 30; i++) runFrame()
    expect(list.rows()).toBe(0)
    box = own
    for (let i = 0; i < 40; i++) runFrame()
    expect(list.rows()).toBeGreaterThan(0)
    expect(frames.length).toBe(0)
    expect(warnings()).toBe(0)
    list.unmount()
  })

  it('an element that never comes is reported once, and not before the wait is over', async () => {
    const { warnings } = spies()
    const list = mountList(() => null, () => {})
    await flushMicrotasks()
    for (let i = 0; i < 59; i++) runFrame()
    expect(warnings()).toBe(0)
    for (let i = 0; i < 10; i++) runFrame()
    expect(warnings()).toBe(1)
    expect(frames.length).toBe(0)
    list.unmount()
  })

  it('a list that is gone before the wait is over is not reported', async () => {
    const { warnings } = spies()
    const list = mountList(() => null, () => {})
    await flushMicrotasks()
    list.unmount()
    for (let i = 0; i < 70; i++) runFrame()
    expect(warnings()).toBe(0)
  })
})
