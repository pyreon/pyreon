/**
 * Pyreon's own hooks next to the hooks of the layer, over several runs of the body. A run is a component of its own for
 * Pyreon's hooks (`onMount`, `effect()`, and `useHead` or `useQuery`, which are made of them). The hooks of the layer keep
 * what they made as long as the component lives.
 */
import { createContext, Dynamic, ErrorBoundary, nativeCompat, onMount, onUnmount, onUpdate, provide, useContext, type VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { computed, customRef, effectScope, reactive, ref, watch, watchEffect, type WritableComputedRef } from '../index'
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
  const n = ref(0)
  change = () => {
    n.value++
  }
  const shown = (): number => n.value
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

describe("Pyreon's own hooks in a Vue component", () => {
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
      const n = ref(0)
      change = () => {
        n.value++
      }
      provide(Word, `run ${n.value}, `)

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
      const n = ref(0)
      change = () => {
        n.value++
      }
      effect(() => {
        log.push(`effect ${outside()}`)
      })
      onUpdate(() => {
        log.push('update')
      })

      return jsx('p', { children: String(n.value) })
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

describe("Vue's hooks belong to the component", () => {
  it('follow the state after several changes, and end with the component', async () => {
    const store = signal(1)
    const seen: string[] = []
    let doubled!: { readonly value: number }
    const stop = show(() => {
      const n = ref(0)
      change = () => {
        n.value++
      }
      doubled = computed(() => store() * 2)
      watch(n, (value) => {
        seen.push(`watch ${value}`)
      })
      watchEffect(() => {
        seen.push(`effect ${n.value}`)
      })

      return jsx('p', { children: `${n.value} ${doubled.value}` })
    })
    await changes(2)
    expect(root.textContent).toBe('2 2')
    expect([...seen].sort()).toEqual(['effect 0', 'effect 1', 'effect 2', 'watch 1', 'watch 2'])
    expect(_hasSubscribers(store)).toBe(true)

    stop()
    await wait()
    seen.length = 0
    await changes(1)
    expect(seen).toEqual([])
    expect(_hasSubscribers(store)).toBe(false)
    // As in Vue, a computed that is still read has the value of now.
    store.set(5)
    expect(doubled.value).toBe(10)
  })

  it('leaves an effect of an effectScope() to that scope', async () => {
    const seen: number[] = []
    const n = ref(0)
    const scope = effectScope()
    scope.run(() => {
      watchEffect(() => {
        seen.push(n.value)
      })
    })
    n.value++
    scope.stop()
    n.value++
    expect(seen).toEqual([0, 1])
  })
})

it('an error in a later run reaches the ErrorBoundary around the component', async () => {
  const failed = ref(false)
  const Failing = (): VNodeChild => {
    const n = ref(0)
    change = () => {
      failed.value = true
      n.value++
    }
    if (failed.value) throw new Error('boom')

    return jsx('p', { children: 'fine' })
  }
  const stop = mount(jsx(ErrorBoundary, { fallback: () => 'error', children: jsx(Failing, {}) }), root)
  await changes(1)
  expect(root.textContent).toBe('error')
  stop()
})

describe('a hint in development when onMount() starts again and again', () => {
  const page = (): (() => VNodeChild) =>
    function Loads(): VNodeChild {
      const n = ref(0)
      change = () => {
        n.value++
      }
      onMount(() => {})

      return jsx('p', { children: String(n.value) })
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
    expect(hints()[0]).toContain('onMounted()' + '.')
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

it('a cleanup that sets a new value each time is stopped after 100 runs', async () => {
  let runs = 0
  const Restless = (): VNodeChild => {
    runs++
    const spare = ref(0)
    const n = ref(0)
    change = () => {
      n.value++
    }
    onUnmount(() => {
      spare.value++
    })

    return jsx('p', { children: `restless ${spare.value} ${n.value}` })
  }
  const stop = mount(jsx(Restless, {}), root)
  await changes(1)
  expect(runs).toBe(101)
  expect(String(warnings[1]!.mock.calls[0])).toContain('Stopped <Restless> after 100 renders in a row')
  stop()
})

describe('writing the value that is there already', () => {
  const written = async (write: (state: ReturnType<typeof make>) => void): Promise<number> => {
    let runs = 0
    let state!: ReturnType<typeof make>
    const stop = show(() => {
      runs++
      state = make()

      return jsx('p', { children: JSON.stringify([state.one.value, state.double.value, state.all]) })
    })
    await wait()
    const before = runs
    write(state)
    await wait()
    stop()

    return runs - before
  }
  const inner = { deep: 1 }
  const make = () => {
    const one = ref(1)

    return {
      one,
      double: computed({ get: () => one.value * 2, set: (value) => (one.value = value / 2) }),
      all: reactive({ plain: 1, none: undefined, inner, held: ref(1), list: [1, 2] } as Record<string, any>),
    }
  }

  it('does not run the body again', async () => {
    expect(await written(({ one }) => { one.value = 1 })).toBe(0)
    expect(await written(({ double }) => { double.value = 2 })).toBe(0)
    expect(await written(({ all }) => { all.plain = 1 })).toBe(0)
    expect(await written(({ all }) => { all.none = undefined })).toBe(0)
    expect(await written(({ all }) => { all.inner = inner })).toBe(0)
    expect(await written(({ all }) => { Object.assign(all, { inner: all.inner }) })).toBe(0)
    expect(await written(({ all }) => { all.inner.deep = 1 })).toBe(0)
    expect(await written(({ all }) => { all.held = 1 })).toBe(0)
    expect(await written(({ all }) => { all.list[1] = 2 })).toBe(0)
    expect(await written(({ all }) => { delete all.missing })).toBe(0)
  })

  it('and a change does', async () => {
    expect(await written(({ one }) => { one.value = 2 })).toBe(1)
    expect(await written(({ double }) => { double.value = 4 })).toBe(1)
    expect(await written(({ all }) => { all.plain = 2 })).toBe(1)
    expect(await written(({ all }) => { all.fresh = undefined })).toBe(1)
    expect(await written(({ all }) => { all.inner = { deep: 1 } })).toBe(1)
    expect(await written(({ all }) => { all.inner.deep++ })).toBe(1)
    expect(await written(({ all }) => { all.held = 2 })).toBe(1)
    expect(await written(({ all }) => { all.list.push(3) })).toBe(1)
    expect(await written(({ all }) => { all.list.length = 0 })).toBe(1)
    expect(await written(({ all }) => { delete all.plain })).toBe(1)
  })

  it("lets Pyreon's onMount() set a flag", async () => {
    let runs = 0
    const stop = show(() => {
      runs++
      const ready = ref(false)
      onMount(() => {
        ready.value = true
      })

      return jsx('p', { children: ready.value ? 'ready' : 'waiting' })
    })
    await wait()
    expect([root.textContent, runs]).toEqual(['ready', 2])
    stop()
  })
})

it('a customRef() keeps its value over the runs, and its trigger tells who reads it in a function', async () => {
  let runs = 0
  const stop = show(() => {
    runs++
    const n = ref(0)
    let value = 'a'
    const own = customRef<string>((track, trigger) => ({
      get: () => {
        track()

        return value
      },
      set: (next) => {
        value = next
        trigger()
      },
    }))
    change = () => {
      if (n.value === 0) n.value++
      else own.value += 'b'
    }

    return jsx('p', { children: [n.value, () => own.value] })
  })
  await changes(3)
  expect([root.textContent, runs]).toEqual(['1abb', 2])
  stop()
})

it('rows that each set the state of the next one all run, however many they are', async () => {
  const set: (() => void)[] = []
  const Row = ({ i }: { i: number }): VNodeChild => {
    const n = ref(0)
    set[i] = () => {
      n.value++
    }
    if (n.value === 1) set[i + 1]?.()

    return jsx('i', { children: String(n.value) })
  }
  const stop = mount(jsx('div', { children: Array.from({ length: 120 }, (_, i) => jsx(Row, { i })) }), root)
  await wait()
  set[0]!()
  await wait(50)
  expect(root.textContent).toBe('1'.repeat(120))
  expect(warnings[1]).not.toHaveBeenCalled()
  stop()
})

describe('a writable computed()', () => {
  it('does not read what the body has not read', async () => {
    let runs = 0
    let user: { name: string } | null = null
    let name!: WritableComputedRef<string>
    const stop = show(() => {
      runs++
      name = computed({
        get: () => user!.name,
        set: (value) => {
          user = { name: value }
        },
      })

      return jsx('p', { children: 'x' })
    })
    name.value = 'Ann'
    await wait()
    expect(user).toEqual({ name: 'Ann' })
    expect(runs).toBe(1)
    // A getter that fails is reported there.
    expect(warnings[1]).not.toHaveBeenCalled()
    stop()
  })

  it('that failed when the body read it runs the body again once a write has mended it', async () => {
    const text = signal<string | null>(null)
    let name!: WritableComputedRef<string | null>
    const stop = show(() => {
      name = computed({ get: () => text()!.toUpperCase(), set: (value) => text.set(value) })

      return jsx('p', { children: name.value ?? 'no name' })
    })
    expect(root.textContent).toBe('no name')
    name.value = 'ann'
    await wait()
    expect(root.textContent).toBe('ANN')
    stop()
  })

  it('that cannot be read after a write runs the body again and reports nothing', async () => {
    const user = signal<{ name: string } | null>({ name: 'Ann' })
    let name!: WritableComputedRef<string | null>
    const stop = show(() => {
      name = computed({
        get: () => user()!.name,
        set: (value) => user.set(value === null ? null : { name: value }),
      })

      return jsx('p', { children: user() ? name.value : 'signed out' })
    })
    name.value = null
    await wait()
    expect(root.textContent).toBe('signed out')
    for (const spy of warnings) expect(spy).not.toHaveBeenCalled()
    stop()
  })
})
