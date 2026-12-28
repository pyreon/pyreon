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
import { afterUpdate, onMount as onMountOfSvelte, writable } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const outside = signal(0)
const Word = createContext('none')
const count = writable(0)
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

function Page(): VNodeChild {
  let now = 0
  count.subscribe((value) => {
    now = value
  })
  change = () => count.update((value) => value + 1)
  const shown = (): number => now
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
  count.set(0)
  root = document.createElement('div')
  warnings = [vi.spyOn(console, 'warn').mockImplementation(() => {}), spyOnErrors()]
})

afterEach(() => {
  for (const spy of warnings) spy.mockRestore()
})

describe("Pyreon's own hooks in a Svelte component", () => {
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
      let n = 0
      count.subscribe((value) => {
        n = value
      })
      change = () => count.update((value) => value + 1)
      provide(Word, `run ${n}, `)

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
      let n = 0
      count.subscribe((value) => {
        n = value
      })
      change = () => count.update((value) => value + 1)
      effect(() => {
        log.push(`effect ${outside()}`)
      })
      onUpdate(() => {
        log.push('update')
      })

      return jsx('p', { children: String(n) })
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

describe('a hint in development when onMount() starts again and again', () => {
  const page = (): (() => VNodeChild) =>
    function Loads(): VNodeChild {
      let n = 0
      count.subscribe((value) => {
        n = value
      })
      change = () => count.update((value) => value + 1)
      onMount(() => {})

      return jsx('p', { children: String(n) })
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
    expect(hints()[0]).toContain("onMount() of 'svelte'" + '.')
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
    count.subscribe(() => {})
    change = () => count.set(1)
    onUnmount(() => {
      count.update((value) => value + 1)
    })

    return jsx('p', { children: 'restless' })
  }
  const stop = mount(jsx(Restless, {}), root)
  await changes(1)
  expect(runs).toBe(51)
  expect(String(warnings[1]!.mock.calls[0])).toContain('Stopped <Restless> after 50 renders in a row')
  stop()
})

it('rows that each set the state of the next one all run, however many they are', async () => {
  const states = Array.from({ length: 120 }, () => writable(0))
  const set: (() => void)[] = []
  const Row = ({ i }: { i: number }): VNodeChild => {
    let n = 0
    states[i]!.subscribe((value) => {
      n = value
    })
    set[i] = () => states[i]!.update((value) => value + 1)
    if (n === 1) set[i + 1]?.()

    return jsx('i', { children: String(n) })
  }
  const stop = mount(jsx('div', { children: Array.from({ length: 120 }, (_, i) => jsx(Row, { i })) }), root)
  await wait()
  set[0]!()
  await wait(50)
  expect(root.textContent).toBe('1'.repeat(120))
  expect(warnings[1]).not.toHaveBeenCalled()
  stop()
})

it.each([
  ['onMount()', onMountOfSvelte],
  ['afterUpdate()', afterUpdate],
])('an effect() made in %s of the layer ends with the component', async (_, hook) => {
  const Follows = (): VNodeChild => {
    hook(() => {
      effect(() => {
        log.push(`effect ${outside()}`)
      })
    })

    return jsx('p', { children: 'x' })
  }
  const stop = mount(jsx(Follows, {}), root)
  await wait()
  outside.set(1)
  expect(log).toEqual(['effect 0', 'effect 1'])
  stop()
  await wait()
  expect(_hasSubscribers(outside)).toBe(false)
})
