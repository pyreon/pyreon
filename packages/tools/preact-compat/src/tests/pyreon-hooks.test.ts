/**
 * Pyreon's own hooks next to the hooks of the layer, over several runs of the body. A run is a component of its own for
 * Pyreon's hooks (`onMount`, `effect()`, and `useHead` or `useQuery`, which are made of them). The hooks of the layer keep
 * what they made as long as the component lives.
 */
import { Dynamic, onMount, onUnmount, type VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { serverRenderers } from '@pyreon/test-utils/server'
import { memo, use } from '../compat'
import { useEffect, useState } from '../hooks'
import { Suspense } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const outside = signal(0)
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
  const [n, setN] = useState(0)
  change = () => setN((last) => last + 1)
  useEffect(() => {
    log.push(`useEffect ${n}`)
  }, [n])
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

  return jsx('p', { children: `page ${n}` })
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

describe("Pyreon's own hooks in a Preact component", () => {
  const ways = { 'as JSX': () => jsx(Page, {}), 'mounted by the framework': () => jsx(Dynamic, { component: Page }) }

  it.each(Object.entries(ways))('begin and end with each run, %s', async (_, tree) => {
    const stop = mount(tree(), root)
    await wait()
    expect(log).toEqual(['effect 0', 'mount', 'useEffect 0'])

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

  it('end after the new content is there, and before the hooks of the new run start', async () => {
    const seen: string[] = []
    const Two = (): VNodeChild => {
      const [n, setN] = useState(0)
      change = () => setN(1)
      onMount(() => {
        seen.push(`mount ${n}: ${root.textContent}`)
      })
      onUnmount(() => {
        seen.push(`unmount ${n}: ${root.textContent}`)
      })

      return jsx('p', { children: `run ${n}` })
    }
    const stop = mount(jsx(Two, {}), root)
    await changes(1)
    expect(seen).toEqual(['mount 0: run 0', 'unmount 0: run 1', 'mount 1: run 1'])
    stop()
  })

  it('go on in a memo() component that its parent does not change', async () => {
    const Child = memo(() => {
      onMount(() => {
        log.push('child mount')
      })
      onUnmount(() => {
        log.push('child unmount')
      })

      return jsx('i', { children: 'child' })
    })
    const Parent = (): VNodeChild => {
      const [n, setN] = useState(0)
      change = () => setN((last) => last + 1)

      return jsx('p', { children: [String(n), jsx(Child, {})] })
    }
    const stop = mount(jsx(Parent, {}), root)
    await changes(2)
    expect(root.textContent).toBe('2child')
    expect(log).toEqual(['child mount'])
    stop()
    expect(log).toEqual(['child mount', 'child unmount'])
  })

  it('of a body that waits with use() belong to the run that is shown', async () => {
    const entries: string[] = []
    let load!: Promise<string>
    const Waits = (): VNodeChild => {
      const [n, setN] = useState(0)
      change = () => {
        load = later(`data ${n + 1}`)
        setN(n + 1)
      }
      const entry = `run ${n}`
      entries.push(entry)
      onUnmount(() => {
        entries.splice(entries.indexOf(entry), 1)
      })
      effect(() => {
        log.push(`effect ${outside()}`)
      })
      onMount(() => {
        log.push(`mount ${n}`)
      })

      return jsx('p', { children: use(load) })
    }
    const later = (text: string): Promise<string> => wait(5).then(() => text)
    load = later('data 0')
    const stop = mount(jsx(Suspense, { fallback: 'wait', children: jsx(Waits, {}) }), root)
    await wait(20)
    expect(root.textContent).toBe('data 0')
    expect(entries).toEqual(['run 0'])
    expect(log.filter((entry) => entry.startsWith('mount'))).toEqual(['mount 0'])

    change()
    await wait(30)
    expect(root.textContent).toBe('data 1')
    expect(entries).toEqual(['run 1'])
    expect(log.filter((entry) => entry.startsWith('mount'))).toEqual(['mount 0', 'mount 1'])
    log = []
    outside.set(1)
    expect(log).toEqual(['effect 1'])

    stop()
    log = []
    outside.set(2)
    expect(entries).toEqual([])
    expect(log).toEqual([])
  })

  it.each(serverRenderers(typedJsx as never))('of a body that waits on a server belong to the run that is shown, %s', async (_, render) => {
    const entries: string[] = []
    const first = wait(5).then(() => 'Ada')
    const second = first.then(() => 'Lovelace')
    let runs = 0
    const Waits = (): VNodeChild => {
      const entry = `run ${++runs}`
      entries.push(entry)
      onUnmount(() => {
        entries.splice(entries.indexOf(entry), 1)
      })

      return jsx('p', { children: `${use(first)} ${use(second)}` })
    }
    const App = (): VNodeChild => jsx(Suspense, { fallback: 'wait', children: jsx(Waits, {}) })
    expect(await render(App as never)).toContain('<p>Ada Lovelace</p>')
    expect(runs).toBe(3)
    expect(entries).toEqual(['run 3'])
    for (const spy of warnings) expect(spy).not.toHaveBeenCalled()
  })

  it('are not stopped by one that throws', async () => {
    const Throws = (): VNodeChild => {
      const [n, setN] = useState(0)
      change = () => setN((last) => last + 1)
      onMount(() => {
        throw new Error('boom')
      })
      onMount(() => {
        log.push(`mount ${n}`)
      })
      onUnmount(() => {
        throw new Error('boom')
      })
      onUnmount(() => {
        log.push(`unmount ${n}`)
      })

      return jsx('p', { children: String(n) })
    }
    const stop = mount(jsx(Throws, {}), root)
    await changes(1)
    stop()
    expect(root.textContent).toBe('')
    expect(log).toEqual(['mount 0', 'unmount 0', 'mount 1', 'unmount 1'])
  })
})

describe('a hint in development when onMount() starts again and again', () => {
  const page = (): (() => VNodeChild) =>
    function Loads(): VNodeChild {
      const [n, setN] = useState(0)
      change = () => setN((last) => last + 1)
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
    expect(hints()[0]).toContain('useEffect(…, [])' + '.')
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

it('a hook that takes its own component off the page ends what it set up', async () => {
  const seen: string[] = []
  const store = signal(0)
  let leave = (): void => {}
  const Leaves = (): VNodeChild => {
    const [n, setN] = useState(0)
    change = () => setN((last) => last + 1)
    onMount(() => {
      effect(() => {
        seen.push(`effect ${store()}`)
      })
      if (n === 1) leave()

      return () => {
        seen.push(`end ${n}`)
      }
    })

    return jsx('p', { children: String(n) })
  }
  leave = mount(jsx('div', { children: jsx(Leaves, {}) }), root)
  await changes(1)
  store.set(1)
  expect(seen).toEqual(['effect 0', 'end 0', 'effect 0', 'end 1'])
})
