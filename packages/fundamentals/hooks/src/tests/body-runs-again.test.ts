/**
 * The body of a React or Preact component runs again with every state change, and calls each hook again. What a hook holds (a
 * state, a timer, a connection, a place in an order) lasts as long as the component calls it.
 */
import { Dynamic, h, onMount, type VNodeChild } from '@pyreon/core'
import { type Signal, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { useRef, useState, wrapComponent } from '@pyreon/runtime-dom/compat'
import * as hooks from '../index'

const wait = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

let root: HTMLElement
let runs = 0
let change = (): void => {}
let stop = (): void => {}

/** Mount a component whose body calls `body` with the number of the run, and runs again with each `change()`. */
function start(body: (n: number) => VNodeChild): void {
  runs = 0
  const Page = (): VNodeChild => {
    if (++runs > 50) throw new Error('the body runs without an end')
    const [n, set] = useState(0)
    change = () => set((last) => last + 1)

    return body(n)
  }
  stop = mount(h(wrapComponent(Page), null), root)
}

const changes = async (many: number): Promise<void> => {
  for (let i = 0; i < many; i++) {
    change()
    await wait()
  }
}

beforeEach(() => {
  root = document.createElement('div')
  document.body.append(root)
})

afterEach(() => {
  stop()
  stop = () => {}
  root.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** What a hook needs to be called at all. */
const args: Record<string, () => unknown[]> = {
  useClickOutside: () => [() => null, () => {}],
  useControllableState: () => [{ value: () => undefined, defaultValue: 1 }],
  useDebouncedCallback: () => [() => {}, 10],
  useDebouncedValue: () => [() => 1, 10],
  useElementSize: () => [() => null],
  useEventListener: () => ['click', () => {}],
  useFetch: () => ['/data'],
  useFocusTrap: () => [() => null],
  useInertOthers: () => [() => null],
  useInfiniteScroll: () => [() => {}],
  useIntersection: () => [() => null],
  useInterval: () => [() => {}, null],
  useIsomorphicLayoutEffect: () => [() => undefined],
  useKeyboard: () => ['a', () => {}],
  useLatest: () => [1],
  useMediaQuery: () => ['(min-width: 1px)'],
  usePrevious: () => [() => 1],
  useThrottledCallback: () => [() => {}, 10],
  useTimeAgo: () => [0],
  useTimeout: () => [() => {}, null],
  useUpdateEffect: () => [() => 1, () => undefined],
  useWebSocket: () => ['wss://pyreon.dev'],
}

/** These hold nothing between two runs: they ask the platform, or are an effect of their run. A state goes to its own test. */
const holdsNothing = [
  'useBiometrics',
  'useCamera',
  'useControllableState',
  'useDatabase',
  'useDeviceInfo',
  'useFilePicker',
  'useHaptics',
  'useImagePicker',
  'useLinking',
  'useMergedRef',
  'useNotifications',
  'useSecureStorage',
  'useShare',
]

const all = Object.entries(hooks as unknown as Record<string, (...given: unknown[]) => unknown>).filter(([name]) => /^use[A-Z]/.test(name))

describe('every hook of the package', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', () => new Promise(() => {}))
  })

  it.each(all)('%s gives every run the same', async (name, use) => {
    const given: unknown[] = []
    start(() => {
      given.push(use(...(args[name]?.() ?? [])))

      return null
    })
    await changes(3)
    expect(given.length).toBeGreaterThanOrEqual(4)
    expect(given.length).toBeLessThan(10)
    expect(new Set(given).size === 1).toBe(!holdsNothing.includes(name))
  })
})

describe('a body that shows what a hook found', () => {
  /** An element of 100 px that the observers see at once. */
  function watchable(): void {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 104, height: 54 } as DOMRect)
    const observer = (entry: (target: Element) => object) =>
      class {
        constructor(private readonly tell: (entries: object[]) => void) {}

        observe(target: Element): void {
          setTimeout(() => this.tell([entry(target)]))
        }

        unobserve(): void {}
        disconnect(): void {}
      }
    vi.stubGlobal('ResizeObserver', observer((target) => ({ target, contentRect: { width: 100, height: 50 } })))
    vi.stubGlobal('IntersectionObserver', observer((target) => ({ target, isIntersecting: true })))
  }

  const found: Record<string, [(ref: { current: HTMLElement | null }) => unknown, string]> = {
    useElementSize: [(ref) => hooks.useElementSize(() => ref.current)().width, '100'],
    useIntersection: [(ref) => hooks.useIntersection(() => ref.current)()?.isIntersecting, 'true'],
    useMediaQuery: [() => hooks.useMediaQuery('(min-width: 1px)')(), 'true'],
    useSizeClass: [() => hooks.useSizeClass()(), 'regular'],
    useWindowScroll: [() => hooks.useWindowScroll().position().y, '0'],
    useIdle: [() => hooks.useIdle({ timeoutMs: 5 })(), 'true'],
    useFetch: [() => (hooks.useFetch<{ name: string }>('/data').data() ?? { name: '' }).name, 'Ada'],
    useDebouncedValue: [() => hooks.useDebouncedValue(() => 'text', 5)(), 'text'],
    useTimeAgo: [() => hooks.useTimeAgo(new Date(Date.now()))(), 'just now'],
  }

  it.each(Object.entries(found))('%s settles', async (_, [use, expected]) => {
    watchable()
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    const request = vi.fn(async () => new Response('{"name":"Ada"}'))
    vi.stubGlobal('fetch', request)
    start(() => {
      const ref = useRef<HTMLElement | null>(null)

      return h('p', { ref }, String(use(ref)))
    })
    await wait(30)
    await changes(2)
    await wait(30)
    expect(root.textContent).toBe(expected)
    const settled = runs
    await wait(60)
    expect(runs).toBe(settled)
    expect(request.mock.calls.length).toBeLessThan(2)
    vi.restoreAllMocks()
  })

  it('useIntersection finds its element at the first run, and follows the one of the last run', async () => {
    let seen: Element[] = []
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        private target: Element | undefined

        observe(target: Element): void {
          seen.push((this.target = target))
        }

        disconnect(): void {
          seen = seen.filter((el) => el !== this.target)
        }
      },
    )
    start((n) => {
      const ref = useRef<HTMLElement | null>(null)
      hooks.useIntersection(() => ref.current)

      return n < 2 ? h('p', { ref }) : h('b', { ref })
    })
    expect(seen.map((el) => el.tagName)).toEqual(['P'])
    await changes(1)
    expect(seen.map((el) => el.tagName)).toEqual(['P'])
    await changes(1)
    expect(seen.map((el) => el.tagName)).toEqual(['B'])
    stop()
    expect(seen).toEqual([])
  })

  it('useFetch: another request is another one, and the last one is not awaited any more', async () => {
    const asked: string[] = []
    const aborted: string[] = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      asked.push(url)
      init.signal?.addEventListener('abort', () => aborted.push(url))

      return new Promise(() => {})
    })
    start((n) => {
      hooks.useFetch(`/user/${n < 2 ? 1 : 2}`)

      return null
    })
    await changes(3)
    expect([asked, aborted]).toEqual([['/user/1', '/user/2'], ['/user/1']])
    stop()
    expect(aborted).toEqual(asked)
  })
})

describe('a state in a hook', () => {
  it('useToggle, useCounter and useControllableState keep it', async () => {
    let toggle!: () => void
    let counter!: hooks.UseCounterResult
    let choose!: (next: number) => void
    start((n) => {
      const open = hooks.useToggle()
      const [chosen, setChosen] = hooks.useControllableState<number>({ value: () => undefined, defaultValue: 1 })
      toggle = open.toggle
      choose = setChosen
      counter = hooks.useCounter(5, { max: n < 5 ? 6 : 20 })

      return [open.value(), counter.count(), chosen()].join(' ')
    })
    toggle()
    choose(2)
    counter.inc(3)
    await changes(2)
    expect(root.textContent).toBe('true 6 2')
    // The limit is that of the last run.
    await changes(4)
    counter.inc(3)
    await wait()
    expect(root.textContent).toBe('true 9 2')
  })

  it('usePrevious and useLatest see the values of the runs', async () => {
    const seen: unknown[] = []
    let first: { readonly current: number } | undefined
    start((n) => {
      const previous = hooks.usePrevious(() => n)
      const latest = hooks.useLatest(n)
      first ??= latest
      seen.push(first.current)

      return String(previous())
    })
    await changes(3)
    expect(root.textContent).toBe('2')
    expect(seen.at(-1)).toBe(3)
  })

  it('usePrevious and useDebouncedValue take new objects with the same content for the same value', async () => {
    let previous!: () => object | undefined
    start((n) => {
      const query = (): object => ({ page: n, rows: [{ id: n }], none: null })
      previous = hooks.usePrevious(() => ({ ...query(), pick: () => n, from: new Date(5) }))

      return JSON.stringify([previous(), hooks.useDebouncedValue(query, 5)()])
    })
    await wait(30)
    expect([runs, root.textContent]).toEqual([1, '[null,{"page":0,"rows":[{"id":0}],"none":null}]'])
    expect(previous()).toBeUndefined()
    change()
    await wait(60)
    const from = new Date(5).toJSON()
    expect(root.textContent).toBe(
      `[{"page":0,"rows":[{"id":0}],"none":null,"from":"${from}"},{"page":1,"rows":[{"id":1}],"none":null}]`,
    )
    // The state, the previous value and the late one ask for one run each.
    expect(runs).toBe(4)
  })

  it('useDebouncedValue sees another function of the same code, another signal and another date', async () => {
    const over = (limit: number) => (value: number): boolean => value > limit
    const values: unknown[] = [over(1), over(2), signal(1), signal(1), { keep: over(1) }, { keep: over(2) }, [new Date(1)], [new Date(2)]]
    let late!: () => unknown
    start((n) => {
      late = hooks.useDebouncedValue(() => values[n], 1)

      return null
    })
    for (const value of values) {
      await wait()
      expect(late()).toBe(value)
      change()
    }
  })

  it('usePrevious sees an object of another kind, another length, another key or another function', async () => {
    const values: unknown[] = [[1], { 0: 1 }, { 0: 1, a: 1 }, { 0: 1, b: 1 }, null, Object.assign(Object.create(null), { a: 1 }), new Date(1), new Date(2)]
    values.push({ pick: () => 1 }, { pick: () => 2 }, 'text')
    const seen: unknown[] = []
    start((n) => {
      seen[n] = hooks.usePrevious(() => values[n])()

      return null
    })
    await changes(10)
    expect(seen).toEqual([undefined, ...values.slice(0, 10)])
  })
})

describe('a callback', () => {
  it('useEventListener calls the same function once, however often the body ran', async () => {
    const clicked = vi.fn()
    start(() => {
      hooks.useEventListener('click', clicked)

      return null
    })
    for (let i = 1; i <= 3; i++) {
      await changes(1)
      window.dispatchEvent(new Event('click'))
      expect(clicked).toHaveBeenCalledTimes(i)
    }
    stop()
    window.dispatchEvent(new Event('click'))
    expect(clicked).toHaveBeenCalledTimes(3)
  })

  it('useDebouncedCallback saves once what was typed, with the callback of the last run', async () => {
    vi.useFakeTimers()
    const saved: string[] = []
    let type = (_: string): void => {}
    start((n) => {
      const save = hooks.useDebouncedCallback((text: string) => saved.push(`${text} in run ${n}`), 30)
      type = (text) => {
        change()
        save(text)
      }

      return null
    })
    for (const text of ['a', 'ab', 'abc']) {
      type(text)
      await vi.advanceTimersByTimeAsync(5)
    }
    expect(saved).toEqual([])
    await vi.advanceTimersByTimeAsync(60)
    expect(saved).toEqual(['abc in run 3'])
  })

  it('useThrottledCallback makes its last call', async () => {
    vi.useFakeTimers()
    const moved: number[] = []
    let move = (_: number): void => {}
    start(() => {
      const report = hooks.useThrottledCallback((x: number) => void moved.push(x), 30)
      move = (x) => {
        change()
        report(x)
      }

      return null
    })
    for (const x of [1, 2, 3]) {
      move(x)
      await vi.advanceTimersByTimeAsync(5)
    }
    await vi.advanceTimersByTimeAsync(60)
    expect(moved).toEqual([1, 3])
  })

  it('useInterval and useTimeout go on under a body that runs more often than they do', async () => {
    const ticks: number[] = []
    const over: number[] = []
    start((n) => {
      hooks.useInterval(() => void ticks.push(n), 40)
      hooks.useTimeout(() => void over.push(n), 40)

      return null
    })
    for (let i = 0; i < 20; i++) {
      change()
      await wait(10)
    }
    expect(ticks.length).toBeGreaterThanOrEqual(3)
    expect(ticks.at(-1)).toBeGreaterThan(ticks[0]!)
    expect(over).toHaveLength(1)
    stop()
    ticks.length = 0
    await wait(60)
    expect(ticks).toEqual([])
  })

  it('useDialog calls the onClose of the last run', async () => {
    const closed: number[] = []
    start((n) => h('dialog', { ref: hooks.useDialog({ onClose: () => void closed.push(n) }).ref }))
    await changes(3)
    root.querySelector('dialog')!.dispatchEvent(new Event('close'))
    expect(closed).toEqual([3])
  })

  it('useInfiniteScroll loads with the callback of the last run, not while that one waits', async () => {
    let see = (): void => {}
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(tell: (entries: object[]) => void) {
          see = () => tell([{ isIntersecting: true }])
        }

        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    )
    const loaded: number[] = []
    start((n) => h('div', { ref: hooks.useInfiniteScroll(() => void loaded.push(n), { pending: () => n === 1 }).ref }))
    await changes(1)
    see()
    expect(loaded).toEqual([])
    await changes(1)
    see()
    expect(loaded).toEqual([2])
    expect(root.querySelectorAll('[aria-hidden]')).toHaveLength(1)
  })

  it('useInfiniteScroll asks for `pending` when the body is over, and looks again after a load', () => {
    let see = (): void => {}
    const again = vi.fn()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        unobserve = again

        constructor(tell: (entries: object[]) => void) {
          see = () => tell([{ isIntersecting: true }])
        }

        observe(): void {}
        disconnect(): void {}
      },
    )
    let loading!: Signal<boolean>
    // A component of Pyreon: its body runs once.
    const Page = (): VNodeChild => {
      const { ref } = hooks.useInfiniteScroll(() => {}, { pending: () => busy() })
      const busy = signal(false)
      loading = busy

      return h('div', { ref })
    }
    stop = mount(h(Page, null), root)
    see()
    loading.set(true)
    loading.set(false)
    expect(again).toHaveBeenCalledTimes(1)
  })
})

describe('a dialog over a dialog', () => {
  const tab = (): void => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
  let inner!: Signal<boolean>

  /** Two dialogs next to each other in the page. The outer one runs again; the inner one does not. */
  function open(use: (getEl: () => HTMLElement | null) => void): void {
    inner = signal(false)
    const Inner = (): VNodeChild => {
      useState(0)
      const ref = useRef<HTMLElement | null>(null)
      use(() => ref.current)

      return h('div', { ref, id: 'inner' }, h('button', { id: 'i1' }), h('button', { id: 'i2' }))
    }
    const Outer = (): VNodeChild => {
      const [n, set] = useState(0)
      change = () => set(n + 1)
      const ref = useRef<HTMLElement | null>(null)
      use(() => ref.current)

      return h('div', { ref, id: 'outer', title: String(n) }, h('button', { id: 'o1' }), h('button', { id: 'o2' }))
    }
    stop = mount(h('main', null, h(wrapComponent(Outer), null), () => inner() && h(wrapComponent(Inner), null)), root)
  }

  it('useFocusTrap: Tab stays in the inner one', async () => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as never)
    open((getEl) => hooks.useFocusTrap(getEl))
    await wait()
    inner.set(true)
    await wait()
    await changes(3)
    root.querySelector<HTMLElement>('#i2')!.focus()
    tab()
    expect(document.activeElement?.id).toBe('i1')
    vi.restoreAllMocks()
  })

  it('useInertOthers: the inner one stays usable, and nothing is left when both are gone', async () => {
    open((getEl) => hooks.useInertOthers(getEl))
    await wait()
    inner.set(true)
    await wait()
    await changes(3)
    expect(root.querySelector('#inner')!.closest('[inert]')).toBeNull()
    expect(root.querySelector('#outer')!.closest('[inert]')).not.toBeNull()
    inner.set(false)
    await wait()
    expect(root.querySelector('#outer')!.closest('[inert]')).toBeNull()
    stop()
    expect(document.querySelector('[inert]')).toBeNull()
  })
})

describe('what a hook has started', () => {
  it('useGeolocation, useScrollLock and useCrashReporter go on until the component is gone', async () => {
    const watching: number[] = []
    vi.stubGlobal('navigator', {
      geolocation: { watchPosition: () => watching.push(1), clearWatch: () => watching.pop() },
    })
    const listening = new Set<unknown>()
    const add = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => {
      if (type === 'unhandledrejection') listening.add(listener)
    })
    const remove = vi.spyOn(window, 'removeEventListener').mockImplementation((_, listener) => void listening.delete(listener))
    start(() => {
      const place = hooks.useGeolocation()
      const scroll = hooks.useScrollLock()
      const crash = hooks.useCrashReporter()
      onMount(() => {
        place.start()
        scroll.lock()
        crash.start()
      })

      return String(place.isTracking())
    })
    await changes(3)
    expect([root.textContent, watching, document.body.style.overflow, listening.size]).toEqual(['true', [1], 'hidden', 1])
    stop()
    expect([watching, document.body.style.overflow, listening.size]).toEqual([[], '', 0])
    add.mockRestore()
    remove.mockRestore()
  })

  it('useWebSocket keeps its connection, and has another one for another address', async () => {
    const open: string[] = []
    vi.stubGlobal(
      'WebSocket',
      class {
        constructor(readonly url: string) {
          open.push(url)
        }

        close(): void {
          open.splice(open.indexOf(this.url), 1)
        }
      },
    )
    start((n) => {
      const socket = hooks.useWebSocket(n < 3 ? 'wss://one' : 'wss://two')
      onMount(() => socket.connect())

      return null
    })
    await changes(2)
    expect(open).toEqual(['wss://one'])
    await changes(2)
    expect(open).toEqual(['wss://two'])
    stop()
    expect(open).toEqual([])
  })

  it('ends when a run does not call the hook any more', async () => {
    const ticks: number[] = []
    start((n) => {
      if (n < 2) hooks.useInterval(() => void ticks.push(n), 5)

      return null
    })
    await changes(1)
    expect(ticks.length).toBeGreaterThan(0)
    await changes(1)
    ticks.length = 0
    await wait(30)
    expect(ticks).toEqual([])
  })

  it('lasts in a component that the framework mounts and that has no hook of the layer', async () => {
    const saved: string[] = []
    let save = (_: string): void => {}
    const Given = ({ of }: { of: string }): VNodeChild => {
      save = hooks.useDebouncedCallback((text: string) => void saved.push(`${text} of ${of}`), 5)

      return h('p', null, of)
    }
    stop = mount(h(Dynamic, { component: wrapComponent(Given), of: 'Ada' }), root)
    save('text')
    await wait(20)
    expect(saved).toEqual(['text of Ada'])
    save('late')
    stop()
    await wait(20)
    expect(saved).toHaveLength(1)
  })
})
