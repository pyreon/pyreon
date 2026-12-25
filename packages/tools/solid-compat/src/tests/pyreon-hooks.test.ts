/**
 * Pyreon's own hooks next to the hooks of the layer, over several runs of the body. A run is a component of its own for
 * Pyreon's hooks (`onMount`, `effect()`, and `useHead` or `useQuery`, which are made of them). The hooks of the layer keep
 * what they made as long as the component lives.
 */
import { createContext, Dynamic, nativeCompat, onMount, onUnmount, onUpdate, provide, useContext, type VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { createEffect, createMemo, createResource, createRoot, createSelector, createSignal, createStore, getOwner, runWithOwner } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const outside = signal(0)
const Word = createContext('none')
let log: string[] = []
let change = (): void => {}
let root: HTMLElement
let warnings: ReturnType<typeof vi.spyOn>[]

const changes = async (many: number): Promise<void> => {
  for (let i = 0; i < many; i++) {
    await wait()
    change()
  }
  await wait()
}

const show = (component: () => VNodeChild): (() => void) => mount(jsx(component, {}), root)

function Page(): VNodeChild {
  const [n, setN] = createSignal(0)
  change = () => setN(n() + 1)
  const shown = n
  onMount(() => {
    log.push('mount')

    return () => {
      log.push('mount ends')
    }
  })
  onUnmount(() => {
    log.push('unmount')
  })
  effect(() => {
    log.push(`effect ${outside()}`)
  })

  return jsx('p', { children: `page ${shown()}` })
}

beforeEach(() => {
  log = []
  outside.set(0)
  root = document.createElement('div')
  warnings = [vi.spyOn(console, 'warn').mockImplementation(() => {}), spyOnErrors()]
})

afterEach(() => {
  for (const spy of warnings) spy.mockRestore()
})

describe("Pyreon's own hooks in a Solid component", () => {
  const ways = { 'as JSX': () => jsx(Page, {}), 'mounted by the framework': () => jsx(Dynamic, { component: Page }) }

  it.each(Object.entries(ways))('begin and end with each run, %s', async (_, tree) => {
    const stop = mount(tree(), root)
    await wait()
    expect(log).toEqual(['effect 0', 'mount'])

    await changes(2)
    expect(root.textContent).toBe('page 2')
    const times = (entry: string): number => log.filter((each) => each === entry).length
    expect([times('mount'), times('mount ends'), times('unmount')]).toEqual([3, 2, 2])

    // Only the effect of the last run is alive.
    outside.set(1)
    expect(times('effect 1')).toBe(1)

    stop()
    await wait()
    outside.set(2)
    expect([times('mount ends'), times('unmount'), times('effect 2')]).toEqual([3, 3, 0])
    for (const spy of warnings) expect(spy).not.toHaveBeenCalled()
  })

  it.each(Object.entries(ways))('render on the server without a complaint, %s', async (_, tree) => {
    expect(await renderToString(tree() as never)).toContain('page 0')
    expect(log).not.toContain('mount')
    for (const spy of warnings) expect(spy).not.toHaveBeenCalled()
  })

  it('let provide() reach what the run shows, and nothing beside it', async () => {
    const Reader = nativeCompat(() => useContext(Word))
    const Provides = (): VNodeChild => {
      const [n, setN] = createSignal(0)
      change = () => setN(n() + 1)
      provide(Word, `run ${n()}, `)

      return jsx('p', { children: jsx(Reader, {}) })
    }
    const stop = mount(jsx('div', { children: [jsx(Provides, {}), jsx(Reader, {})] }), root)
    await changes(2)
    expect(root.textContent).toBe('run 2, none')
    for (const spy of warnings) expect(spy).not.toHaveBeenCalled()
    stop()
  })

  it('call onUpdate() after an effect of the run', async () => {
    const Updates = (): VNodeChild => {
      const [n, setN] = createSignal(0)
      change = () => setN(n() + 1)
      effect(() => {
        log.push(`effect ${outside()}`)
      })
      onUpdate(() => {
        log.push('update')
      })

      return jsx('p', { children: String(n()) })
    }
    const stop = mount(jsx(Updates, {}), root)
    await changes(2)
    log = []
    outside.set(1)
    await wait()
    expect(log).toEqual(['effect 1', 'update'])
    stop()
  })
})

describe("Solid's hooks belong to the component", () => {
  it('follow the state after several changes, and end with the component', async () => {
    const store = signal(1)
    const chosen = signal(1)
    const seen: number[] = []
    const stop = show(() => {
      const [n, setN] = createSignal(0)
      change = () => setN(n() + 1)
      const doubled = createMemo(() => store() * 2)
      const isChosen = createSelector(() => chosen())
      createEffect(() => {
        seen.push(n())
      })

      return jsx('p', { children: `${n()} ${doubled()} ${isChosen(1)}` })
    })
    await changes(2)
    expect(root.textContent).toBe('2 2 true')
    expect(seen).toEqual([0, 1, 2])
    expect([_hasSubscribers(store), _hasSubscribers(chosen)]).toEqual([true, true])

    stop()
    await wait()
    await changes(1)
    expect(seen).toEqual([0, 1, 2])
    expect([_hasSubscribers(store), _hasSubscribers(chosen)]).toEqual([false, false])
  })

  it('leaves an effect of a createRoot() to that root', async () => {
    const store = signal(0)
    const seen: number[] = []
    let end!: () => void
    const stop = show(() => {
      createRoot((dispose) => {
        end = dispose
        createEffect(() => {
          seen.push(store())
        })
      })

      return jsx('p', { children: 'root' })
    })
    await wait()
    store.set(1)
    end()
    store.set(2)
    expect(seen).toEqual([0, 1])
    stop()
  })
})

describe('a hint in development when onMount() starts again and again', () => {
  const page = (): (() => VNodeChild) =>
    function Loads(): VNodeChild {
      const [n, setN] = createSignal(0)
      change = () => setN(n() + 1)
      onMount(() => {})

      return jsx('p', { children: String(n()) })
    }
  const hints = (): string[] => warnings[0]!.mock.calls.map(String).filter((text: string) => text.includes('25 times in a row'))

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('comes once, and names the hook that runs once', async () => {
    const Loads = page()
    const stop = mount(jsx('div', { children: [jsx(Loads, {}), jsx('i', {})] }), root)
    await changes(24)
    expect(hints()).toEqual([])
    await changes(10)
    expect(hints()).toEqual([expect.stringMatching(/^\[Pyreon\] <Loads>: onMount\(\)/)])
    expect(hints()[0]).toContain("onMount() of 'solid-js'" + '.')
    stop()
  })

  it('does not count what the user does, nor what comes before a pause', async () => {
    const stop = mount(jsx(page(), {}), root)
    for (let i = 0; i < 40; i++) {
      vi.stubGlobal('event', { type: 'input', target: root })
      change()
      await wait(0)
    }
    vi.unstubAllGlobals()
    await changes(20)
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 1000)
    await changes(20)
    clock.mockRestore()
    expect(hints()).toEqual([])
    stop()
  })

  it('does not count the window as it changes its size', async () => {
    const stop = mount(jsx(page(), {}), root)
    for (let i = 0; i < 40; i++) {
      // In a browser the window is the global object. In happy-dom it is another one.
      vi.stubGlobal('event', { type: 'resize', target: globalThis })
      change()
      await wait(0)
    }
    expect(hints()).toEqual([])
    stop()
  })

  it('does not count a clock that ticks once a second', async () => {
    const stop = mount(jsx(page(), {}), root)
    let now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    for (let i = 0; i < 40; i++) {
      now += 1000
      change()
      await wait(0)
    }
    clock.mockRestore()
    expect(hints()).toEqual([])
    stop()
  })

  it('counts a loop that began with one event', async () => {
    const stop = mount(jsx(page(), {}), root)
    vi.stubGlobal('event', { type: 'click', target: root })
    await changes(30)
    expect(hints()).toHaveLength(1)
    stop()
  })

  it('counts the answers of an XMLHttpRequest, each with an event of its own', async () => {
    const stop = mount(jsx(page(), {}), root)
    for (let i = 0; i < 30; i++) {
      vi.stubGlobal('event', { type: 'loadend', target: new XMLHttpRequest() })
      change()
      await wait(0)
    }
    expect(hints()).toHaveLength(1)
    stop()
  })
})

it('a cleanup that sets a new value each time is stopped after 50 runs', async () => {
  let runs = 0
  const Restless = (): VNodeChild => {
    runs++
    const [spare, setSpare] = createSignal(0)
    const [n, setN] = createSignal(0)
    change = () => setN(n() + 1)
    onUnmount(() => {
      setSpare(spare() + 1)
    })

    return jsx('p', { children: 'restless' })
  }
  const stop = mount(jsx(Restless, {}), root)
  await changes(1)
  expect(runs).toBe(51)
  expect(String(warnings[1]!.mock.calls[0])).toContain('Stopped <Restless> after 50 renders in a row')
  stop()
})

describe('what a primitive makes of others', () => {
  it('createResource() asks once, and the signals after it keep their places', async () => {
    let requests = 0
    const stop = show(() => {
      const [data] = createResource(async () => `data ${++requests}`)
      const [n, setN] = createSignal(0)
      change = () => setN(n() + 1)

      return jsx('p', { children: data.loading ? 'loading' : `${data()} ${n()}` })
    })
    await changes(3)
    expect(root.textContent).toBe('data 1 3')
    expect(requests).toBe(1)
    stop()
  })

  it('createResource() asks again when its source changes, and only then', async () => {
    const asked: number[] = []
    const id = signal(1)
    const stop = show(() => {
      const [n, setN] = createSignal(0)
      change = () => setN(n() + 1)
      const [data] = createResource(id, async (of) => {
        asked.push(of)

        return `data ${of}`
      })

      return jsx('p', { children: data.loading ? 'loading' : `${data()} ${n()}` })
    })
    await changes(2)
    id.set(2)
    await wait()
    expect(root.textContent).toBe('data 2 2')
    expect(asked).toEqual([1, 2])
    stop()
  })

  it('createStore() keeps what was written to it', async () => {
    let write!: () => void
    const stop = show(() => {
      const [n, setN] = createSignal(0)
      change = () => setN(n() + 1)
      const [state, setState] = createStore({ name: 'first' })
      write = () => setState('name', 'second')

      return jsx('p', { children: `${state.name} ${n()}` })
    })
    write()
    await changes(2)
    expect(root.textContent).toBe('second 2')
    stop()
  })
})

it('getOwner() in a body gives an owner that lives as long as the component', async () => {
  const store = signal(0)
  const seen: number[] = []
  let owner: ReturnType<typeof getOwner> = null
  const stop = show(() => {
    const [n, setN] = createSignal(0)
    change = () => setN(n() + 1)
    owner ??= getOwner()
    expect(getOwner()).toBe(owner)

    return jsx('p', { children: String(n()) })
  })
  await changes(1)
  runWithOwner(owner, () => {
    createEffect(() => {
      seen.push(store())
    })
  })
  await changes(1)
  store.set(1)
  expect(seen).toEqual([0, 1])
  stop()
  await wait()
  store.set(2)
  expect(seen).toEqual([0, 1])
})

it('rows that each set the state of the next one all run, however many they are', async () => {
  const set: (() => void)[] = []
  const Row = ({ i }: { i: number }): VNodeChild => {
    const [n, setN] = createSignal(0)
    set[i] = () => setN(n() + 1)
    if (n() === 1) set[i + 1]?.()

    return jsx('i', { children: String(n()) })
  }
  const stop = mount(jsx('div', { children: Array.from({ length: 120 }, (_, i) => jsx(Row, { i })) }), root)
  await wait()
  set[0]!()
  await wait(50)
  expect(root.textContent).toBe('1'.repeat(120))
  expect(warnings[1]).not.toHaveBeenCalled()
  stop()
})
