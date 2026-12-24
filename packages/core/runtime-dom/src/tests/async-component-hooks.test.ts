/**
 * The hooks of an async component that is mounted (first render in the browser, client navigation): `onMount` runs
 * when its content is on the page, `onUnmount` when it leaves, both once, as for every other component.
 */
import type { ComponentFn, ErrorContext, VNodeChild } from '@pyreon/core'
import {
  createContext,
  createRef,
  ErrorBoundary,
  For,
  h,
  lazy,
  onErrorCaptured,
  onMount,
  onUnmount,
  provide,
  registerErrorHandler,
  Show,
  Suspense,
  useContext,
} from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, KeepAlive, mount } from '../index'

type Body = () => Promise<VNodeChild>

let host: HTMLElement
let log: string[]
/** Written by a test to see whether an effect of the component still follows it. */
let source: ReturnType<typeof signal<number>>

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  log = []
  source = signal(0)
})

afterEach(() => {
  vi.restoreAllMocks()
  host.remove()
})

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

/** A promise that the test answers. */
function answer() {
  let give!: (value: VNodeChild) => void
  let fail!: (error: unknown) => void
  const promise = new Promise<VNodeChild>((resolve, reject) => {
    give = resolve
    fail = reject
  })

  return { promise, give, fail }
}

/** Every hook writes to `log`. `on page` tells that the element of the component is there when `onMount` runs. */
function hooked(body: (el: ReturnType<typeof createRef<HTMLElement>>) => unknown): ComponentFn {
  return function Hooked() {
    const el = createRef<HTMLElement>()
    onMount(() => {
      log.push(document.contains(el.current) ? 'mount on page' : 'mount')
      effect(() => {
        log.push(`effect ${source()}`)
      })

      return () => {
        log.push('mount cleanup')
      }
    })
    onUnmount(() => {
      log.push('unmount')
    })

    return body(el) as VNodeChild
  } as ComponentFn
}

const ENDED = ['unmount', 'mount cleanup']
const MOUNTED = ['mount on page', 'effect 0']

function expectStopped(): void {
  const before = log.length
  source.set(source.peek() + 1)
  expect(log.slice(before), 'nothing follows the signal any more').toEqual([])
}

describe('the hooks of an async component on mount', () => {
  it('onMount runs once, when the content is on the page; onUnmount when it leaves', async () => {
    const { promise, give } = answer()
    const Page = hooked(async (el) => {
      await promise

      return h('p', { ref: el }, 'page')
    })
    const stop = mount(h('main', null, h(Page, null)), host)
    await settle()
    expect(log, 'nothing before the promise answers').toEqual([])

    give(null)
    await settle()
    expect(host.textContent).toBe('page')
    expect(log).toEqual(MOUNTED)

    stop()
    expect(log).toEqual([...MOUNTED, ...ENDED])
    expectStopped()
  })

  it('the same calls as of a component that is not async', async () => {
    const run = async (Page: ComponentFn): Promise<string[]> => {
      log = []
      const stop = mount(h(Page, null), host)
      await settle()
      stop()

      return log
    }
    const sync = await run(hooked((el) => h('p', { ref: el })))
    expect(await run(hooked(async (el) => h('p', { ref: el })))).toEqual(sync)
  })

  it('a component that shows nothing has them too', async () => {
    const stop = mount(h(hooked(async () => null), null), host)
    await settle()
    expect(log).toEqual(['mount', 'effect 0'])
    stop()
    expect(log).toEqual(['mount', 'effect 0', ...ENDED])
    expectStopped()
  })

  it('the hooks of its content run first', async () => {
    const Child = () => {
      onMount(() => {
        log.push('child')
      })

      return h('i', null)
    }
    mount(h(hooked(async (el) => h('p', { ref: el }, h(Child, null))), null), host)
    await settle()
    expect(log).toEqual(['child', ...MOUNTED])
  })

  it('onMount sees what the component provided', async () => {
    const Ctx = createContext('default')
    const Page = (async () => {
      provide(Ctx, 'own')
      onMount(() => {
        log.push(useContext(Ctx))
      })
      await Promise.resolve()

      return h('p', null)
    }) as unknown as ComponentFn
    mount(h(Page, null), host)
    await settle()
    expect(log).toEqual(['own'])
  })

  it('an onMount that throws stops neither the others nor the page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Page = (async () => {
      onMount(() => {
        throw new Error('boom')
      })
      onMount(() => {
        log.push('second')
      })

      return h('p', null, 'page')
    }) as unknown as ComponentFn
    mount(h(ErrorBoundary, { fallback: () => 'failed' }, h(Page, null)), host)
    await settle()
    expect(log).toEqual(['second'])
    expect(host.textContent).toBe('page')
  })

  it('content that unmounts the page while it is built: onUnmount once, no onMount', async () => {
    let stop = (): void => {}
    const Quit = () => {
      stop()

      return null
    }
    stop = mount(h(hooked(async (el) => [h('p', { ref: el }), h(Quit, null)]), null), host)
    await settle()
    expect(log).toEqual(['unmount'])
    expect(host.textContent).toBe('')
  })

  it('an onMount that unmounts the page: everything ends once', async () => {
    let stop = (): void => {}
    const Child = () => {
      onUnmount(() => {
        log.push('child unmount')
      })

      return h('i', null)
    }
    const Page = (async () => {
      onMount(() => {
        stop()

        return () => {
          log.push('mount cleanup')
        }
      })
      onUnmount(() => {
        log.push('unmount')
      })

      return h('p', null, h(Child, null))
    }) as unknown as ComponentFn
    stop = mount(h(Page, null), host)
    await settle()
    expect(log).toEqual(['child unmount', ...ENDED])
    expect(host.textContent).toBe('')
  })
})

/** Where the component stands. `on` takes it away. */
const PLACES: Record<string, (Page: ComponentFn, on: () => boolean) => VNodeChild> = {
  'a <Show>': (Page, on) => h(Show, { when: on }, h(Page, null)),
  'an accessor': (Page, on) => () => (on() ? h(Page, null) : null),
  'a row of a <For>': (Page, on) =>
    h(For, { each: () => (on() ? [1, 2] : [1]), by: (n: number) => n, children: (n: number) => (n === 2 ? h(Page, null) : h('i', null)) } as never),
  'a <Suspense>': (Page, on) => h(Suspense, { fallback: 'waits' }, () => (on() ? h(Page, null) : null)),
  'a <KeepAlive>': (Page, on) => () => (on() ? h(KeepAlive, null, h(Page, null)) : null),
  'lazy()': (Page, on) => {
    const Lazy = lazy(async () => ({ default: Page }))

    return h(Suspense, { fallback: 'waits' }, () => (on() ? h(Lazy, null) : null))
  },
}

describe.each(Object.entries(PLACES))('an async component in %s', (_, place) => {
  function shown(body: Body) {
    const on = signal(true)
    const stop = mount(h('main', null, place(hooked((el) => body().then((text) => h('p', { ref: el }, text))), on)), host)

    return { on, stop }
  }

  it('onMount when the content is on the page, onUnmount when it is taken away', async () => {
    const { promise, give } = answer()
    const { on, stop } = shown(() => promise)
    await settle()
    expect(log).toEqual([])
    give('page')
    await settle()
    expect(host.textContent).toBe('page')
    expect(log).toEqual(MOUNTED)
    on.set(false)
    expect(host.textContent).toBe('')
    expect(log).toEqual([...MOUNTED, ...ENDED])
    expectStopped()
    stop()
    expect(log).toEqual([...MOUNTED, ...ENDED])
  })

  it('taken away before the promise answers: onUnmount once, no onMount, nothing on the page', async () => {
    const { promise, give } = answer()
    const { on, stop } = shown(() => promise)
    await settle()
    on.set(false)
    expect(log).toEqual(['unmount'])
    give('late')
    await settle()
    expect(host.textContent).toBe('')
    stop()
    expect(log).toEqual(['unmount'])
  })

  it('a promise that is rejected: the boundary shows its fallback, onUnmount once, no onMount', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { promise, fail } = answer()
    const Page = hooked(() => promise)
    const fallback = (error: unknown) => (error as Error).message
    const stop = mount(h(ErrorBoundary, { fallback }, h('main', null, place(Page, () => true))), host)
    await settle()
    fail(new Error('boom'))
    await settle()
    expect(host.textContent).toBe('boom')
    expect(log).toEqual(['unmount'])
    stop()
    expect(log).toEqual(['unmount'])
  })
})

describe('an async component that waits longer than what is around it', () => {
  it('a <KeepAlive> that is switched off meanwhile: onMount runs, and the content stays', async () => {
    const { promise, give } = answer()
    const active = signal(true)
    const Page = hooked((el) => promise.then((text) => h('p', { ref: el }, text)))
    const stop = mount(h(KeepAlive, { active: () => active() }, h(Page, null)), host)
    active.set(false)
    give('page')
    await settle()
    active.set(true)
    expect(host.textContent).toBe('page')
    expect(log).toEqual(MOUNTED)
    stop()
    expect(log).toEqual([...MOUNTED, ...ENDED])
  })

  it('a <Suspense> with a slower one next to it: onMount runs once, when its elements exist', async () => {
    const slow = answer()
    const Slow = (() => slow.promise) as unknown as ComponentFn
    const Page = hooked(async (el) => h('p', { ref: el }, 'page'))
    const stop = mount(h('main', null, h(Suspense, { fallback: 'waits' }, h(Page, null), h(Slow, null))), host)
    await settle()
    expect(host.textContent).toBe('waits')
    // `<Suspense>` holds the content off the page until the slower one is there too.
    expect(log).toEqual(['mount', 'effect 0'])
    slow.give('!')
    await settle()
    expect(host.textContent).toBe('page!')
    expect(log).toEqual(['mount', 'effect 0'])
    stop()
    expect(log).toEqual(['mount', 'effect 0', ...ENDED])
  })
})

describe('an async component that fails', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('no boundary: onUnmount runs when it leaves', async () => {
    const stop = mount(h(hooked(() => Promise.reject(new Error('boom'))), null), host)
    await settle()
    expect(log).toEqual([])
    stop()
    expect(log).toEqual(['unmount'])
  })

  it('its own onErrorCaptured takes the error: onUnmount runs when it leaves', async () => {
    const Page = hooked(() => {
      onErrorCaptured(() => true)

      return Promise.reject(new Error('boom'))
    })
    const stop = mount(h(ErrorBoundary, { fallback: () => 'failed' }, h(Page, null)), host)
    await settle()
    expect(host.textContent).toBe('')
    expect(log).toEqual([])
    stop()
    expect(log).toEqual(['unmount'])
  })

  it('its content throws while it is built: onUnmount once, no onMount', async () => {
    const bad = (): void => {
      throw new Error('boom')
    }
    const stop = mount(h(ErrorBoundary, { fallback: () => 'failed' }, h(hooked(async () => h('p', { ref: bad })), null)), host)
    await settle()
    expect(host.textContent).toBe('failed')
    expect(log).toEqual(['unmount'])
    stop()
    expect(log).toEqual(['unmount'])
  })
})

describe('an async component that fails is reported like one that is not async', () => {
  const boom = new Error('boom')
  const plain = function Bad() {
    throw boom
  } as ComponentFn
  const rejected = async function Bad() {
    throw boom
  } as unknown as ComponentFn

  /** What the error handlers and the console got, and what the page shows. */
  async function run(page: VNodeChild) {
    const reports: Partial<ErrorContext>[] = []
    const stopReports = registerErrorHandler(({ component, phase, error, props }) => {
      reports.push({ component, phase, error, props })
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const stop = mount(page, host)
    await settle()
    const text = host.textContent
    stop()
    stopReports()

    return { reports, logged: logged.mock.calls, text }
  }

  const REPORT = { component: 'Bad', phase: 'setup', error: boom, props: { id: 1 } }

  it.each([
    ['plain', plain],
    ['async', rejected],
  ])('%s, no boundary: one report, one line in the console', async (_, Bad) => {
    const { reports, logged } = await run(h(Bad, { id: 1 }))
    expect(reports).toEqual([REPORT])
    expect(logged).toEqual([['[Pyreon] <Bad> threw during setup:', boom]])
  })

  it.each([
    ['plain', plain],
    ['async', rejected],
  ])('%s, a boundary takes the error: one report, nothing in the console', async (_, Bad) => {
    const { reports, logged, text } = await run(h(ErrorBoundary, { fallback: () => 'failed' }, h(Bad, { id: 1 })))
    expect(text).toBe('failed')
    expect(reports).toEqual([REPORT])
    expect(logged).toEqual([])
  })

  it.each([
    ['plain', plain],
    ['async', rejected],
  ])('%s, the boundary passes the error on to the next one: one report', async (_, Bad) => {
    const inner = {
      fallback: (error: unknown) => {
        throw error
      },
    }
    const page = h(ErrorBoundary, { fallback: () => 'outer' }, h(ErrorBoundary, inner, h(Bad, { id: 1 })))
    const { reports, logged, text } = await run(page)
    expect(text).toBe('outer')
    expect(reports).toEqual([REPORT])
    expect(logged).toEqual([])
  })

  it('its own onErrorCaptured takes the error: one report, nothing in the console', async () => {
    const Bad = async function Bad() {
      onErrorCaptured(() => true)
      throw boom
    } as unknown as ComponentFn
    const { reports, logged } = await run(h(Bad, { id: 1 }))
    expect(reports).toEqual([REPORT])
    expect(logged).toEqual([])
  })

  it.each([
    ['no boundary', (page: VNodeChild) => page, 1],
    ['a boundary', (page: VNodeChild) => h(ErrorBoundary, { fallback: () => 'failed' }, page), 0],
  ])('its content throws while it is built, %s: one report', async (_, around, lines) => {
    const ref = (): void => {
      throw boom
    }
    const Bad = async function Bad() {
      return h('p', { ref })
    } as unknown as ComponentFn
    const { reports, logged } = await run(around(h(Bad, { id: 1 })))
    expect(reports).toEqual([{ ...REPORT, phase: 'render' }])
    expect(logged).toHaveLength(lines)
  })

  it('an error that comes after the component is gone is nobody\'s: no report', async () => {
    const { promise, fail } = answer()
    const reports: unknown[] = []
    const stopReports = registerErrorHandler((context) => {
      reports.push(context)
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const stop = mount(h((() => promise) as unknown as ComponentFn, null), host)
    stop()
    fail(boom)
    await settle()
    stopReports()
    expect(reports).toEqual([])
    expect(logged).not.toHaveBeenCalled()
  })

  it('unmounted twice: its hooks run once', async () => {
    const stop = mount(h(hooked(async (el) => h('p', { ref: el })), null), host)
    await settle()
    stop()
    stop()
    expect(log).toEqual([...MOUNTED, ...ENDED])
  })
})

it('a hook called after the first await warns and never runs', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const Page = (async () => {
    await settle()
    onMount(() => {
      log.push('mount')
    })

    return h('p', null, 'page')
  }) as unknown as ComponentFn
  const stop = mount(h(Page, null), host)
  await settle()
  stop()
  expect(log).toEqual([])
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('before the first `await`'))
})

describe('the hooks of an async component on hydration', () => {
  const page = '<main><!--$pas--><p>page</p><!--$pae--></main>'

  it('onMount and onUnmount run once', async () => {
    host.innerHTML = page
    const Page = hooked(async (el) => h('p', { ref: el }, 'page'))
    const stop = hydrateRoot(host, h('main', null, h(Page, null)))
    await settle()
    stop()
    expect(log.map((line) => line.replace(' on page', ''))).toEqual(['mount', 'effect 0', ...ENDED])
    expectStopped()
  })

  // Known gap: hydration runs `onMount` at once, before the content has its refs and handlers.
  it.fails('known gap: onMount runs when the element is there', async () => {
    host.innerHTML = page
    const Page = hooked(async (el) => h('p', { ref: el }, 'page'))
    hydrateRoot(host, h('main', null, h(Page, null)))
    await settle()
    expect(log).toEqual(MOUNTED)
  })
})
