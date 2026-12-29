/**
 * The hooks of an async component: `onMount` runs when its content is there, `onUnmount` when it leaves, both once,
 * as for every other component. The same when it is mounted (first render in the browser, client navigation) and when
 * it hydrates what the server sent.
 */
import type { ComponentFn, VNode, VNodeChild } from '@pyreon/core'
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
import { renderToString } from '@pyreon/runtime-server'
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
    mount(h(Page, null), host)
    await settle()
    expect(log).toEqual(['second'])
    expect(host.textContent).toBe('page')
  })

  it('an onMount that throws in an ErrorBoundary: the boundary shows it', async () => {
    const Page = (async () => {
      onMount(() => {
        throw new Error('boom')
      })

      return h('p', null, 'page')
    }) as unknown as ComponentFn
    mount(h(ErrorBoundary, { fallback: () => 'failed' }, h(Page, null)), host)
    await settle()
    expect(host.textContent).toBe('failed')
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
    // `<Suspense>` holds the content off the page until the slower one is there too: `onMount` waits with it.
    expect(log).toEqual([])
    slow.give('!')
    await settle()
    expect(host.textContent).toBe('page!')
    expect(log).toEqual(['mount on page', 'effect 0'])
    stop()
    expect(log).toEqual(['mount on page', 'effect 0', ...ENDED])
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

  /** What the error handlers and the console got, and what the page shows. `hydrate`: over the HTML of the page. */
  async function run(show: (Bad: ComponentFn) => VNodeChild, Bad: ComponentFn, hydrate = false) {
    if (hydrate) {
      const Good = (async () => h('p', null, 'page')) as unknown as ComponentFn
      host.innerHTML = await renderToString(show(Good) as VNode)
      expect(host.textContent).toBe('page')
    }
    const reports: Record<string, unknown>[] = []
    const stopReports = registerErrorHandler(({ component, phase, error, props }) => {
      reports.push({ component, phase, error, props })
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const stop = hydrate ? hydrateRoot(host, show(Bad)) : mount(show(Bad), host)
    await settle()
    const text = host.textContent
    stop()
    stopReports()

    return { reports, logged: logged.mock.calls, text }
  }

  const REPORT = { component: 'Bad', phase: 'setup', error: boom, props: { id: 1 } }
  const alone = (Bad: ComponentFn) => h(Bad, { id: 1 })
  const inBoundary = (Bad: ComponentFn) => h(ErrorBoundary, { fallback: () => 'failed' }, h(Bad, { id: 1 }))
  const inTwo = (Bad: ComponentFn) => {
    const fallback = (error: unknown) => {
      throw error
    }

    return h(ErrorBoundary, { fallback: () => 'outer' }, h(ErrorBoundary, { fallback }, h(Bad, { id: 1 })))
  }

  describe.each([
    ['plain', plain],
    ['async', rejected],
  ])('%s', (_, Bad) => {
    it('no boundary: one report, one line in the console', async () => {
      const { reports, logged } = await run(alone, Bad)
      expect(reports).toEqual([REPORT])
      expect(logged).toEqual([['[Pyreon] <Bad> threw during setup:', boom]])
    })

    it('a boundary takes the error: one report, nothing in the console', async () => {
      const { reports, logged, text } = await run(inBoundary, Bad)
      expect(text).toBe('failed')
      expect(reports).toEqual([REPORT])
      expect(logged).toEqual([])
    })

    it('the boundary passes the error on to the next one: one report', async () => {
      const { reports, logged, text } = await run(inTwo, Bad)
      expect(text).toBe('outer')
      expect(reports).toEqual([REPORT])
      expect(logged).toEqual([])
    })
  })

  describe.each([
    ['on mount', false],
    ['on hydration', true],
  ])('async, %s', (_, hydrate) => {
    it('no boundary: one report, one line in the console', async () => {
      const { reports, logged } = await run(alone, rejected, hydrate)
      expect(reports).toEqual([REPORT])
      expect(logged).toEqual([['[Pyreon] <Bad> threw during setup:', boom]])
    })

    it.each([
      ['a boundary takes the error', inBoundary, 'failed'],
      ['the boundary passes the error on to the next one', inTwo, 'outer'],
    ])('%s: one report, nothing in the console', async (_name, show, shown) => {
      const { reports, logged, text } = await run(show, rejected, hydrate)
      expect(text).toBe(shown)
      expect(reports).toEqual([REPORT])
      expect(logged).toEqual([])
    })

    it('its own onErrorCaptured takes the error: one report, nothing in the console', async () => {
      const Bad = async function Bad() {
        onErrorCaptured(() => true)
        throw boom
      } as unknown as ComponentFn
      const { reports, logged, text } = await run(inBoundary, Bad, hydrate)
      expect(text).not.toBe('failed')
      expect(reports).toEqual([REPORT])
      expect(logged).toEqual([])
    })

    it.each([
      ['no boundary', alone, 1],
      ['a boundary', inBoundary, 0],
    ])('its content throws while it is built, %s: one report', async (_name, show, lines) => {
      const ref = (): void => {
        throw boom
      }
      const Bad = async function Bad() {
        return h('p', { ref }, 'page')
      } as unknown as ComponentFn
      const { reports, logged } = await run(show, Bad, hydrate)
      expect(reports).toEqual([{ ...REPORT, phase: 'render' }])
      expect(logged).toHaveLength(lines)
    })

    it('onMount does not run, onUnmount once', async () => {
      await run(inBoundary, hooked(() => Promise.reject(boom)), hydrate)
      expect(log).toEqual(['unmount'])
    })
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

/** On the server a component of `make(true)` has its content at once; in the browser `make(false)` waits for the test. */
async function hydrated(make: (server: boolean) => VNodeChild): Promise<() => void> {
  host.innerHTML = await renderToString(h('main', null, make(true)))
  expect(host.textContent).toBe('page')

  return hydrateRoot(host, h('main', null, make(false)))
}

/** The page that the server sent, and one whose body waits for `body`. */
const either = (server: boolean, body: Body): ComponentFn =>
  server
    ? ((async () => h('p', null, 'page')) as unknown as ComponentFn)
    : hooked((el) => body().then((text) => h('p', { ref: el, onClick: () => log.push('click') }, text)))

describe('the hooks of an async component on hydration', () => {
  it('onMount runs once, when the refs and the handlers are there; onUnmount when it leaves', async () => {
    const { promise, give } = answer()
    const stop = await hydrated((server) => h(either(server, () => promise), null))
    const p = host.querySelector('p')!
    await settle()
    expect(log, 'nothing before the promise answers').toEqual([])

    give('page')
    await settle()
    expect(host.querySelector('p'), 'the element of the server').toBe(p)
    expect(log).toEqual(MOUNTED)
    p.click()
    expect(log).toEqual([...MOUNTED, 'click'])

    stop()
    expect(log).toEqual([...MOUNTED, 'click', ...ENDED])
    expect(host.textContent).toBe('')
    expectStopped()
  })

  it('the hooks of its content run first, and see what is provided', async () => {
    const Ctx = createContext('default')
    const Child = () => {
      onMount(() => {
        log.push('child')
      })

      return h('i', null, 'page')
    }
    const Page = (async () => {
      provide(Ctx, 'own')
      onMount(() => {
        log.push(useContext(Ctx))
      })
      await Promise.resolve()

      return h(Child, null)
    }) as unknown as ComponentFn
    await hydrated(() => h(Page, null))
    await settle()
    expect(log).toEqual(['child', 'own'])
  })

  it('a component that shows nothing, and one whose HTML has no marks, have them too', async () => {
    host.innerHTML = '<main><!--$pas--><!--$pae--></main>'
    const stop = hydrateRoot(host, h('main', null, h(hooked(async () => null), null)))
    await settle()
    expect(log).toEqual(['mount', 'effect 0'])
    stop()
    expect(log).toEqual(['mount', 'effect 0', ...ENDED])

    vi.spyOn(console, 'warn').mockImplementation(() => {})
    log = []
    host.innerHTML = '<main><p>page</p></main>'
    const stopUnmarked = hydrateRoot(host, h('main', null, h(hooked(async () => h('p', null, 'page')), null)))
    await settle()
    expect(log).toEqual(['mount', 'effect 0'])
    stopUnmarked()
    expect(log).toEqual(['mount', 'effect 0', ...ENDED])
  })

  it.each([
    ['another element, without marks', '<main><b>old</b></main>'],
    ['nothing', '<main></main>'],
    ['another element in the marks', '<main><!--$pas--><b>old</b><!--$pae--></main>'],
  ])('the server sent %s: onMount runs when the content of the browser is there', async (_sent, html) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    host.innerHTML = html
    const { promise, give } = answer()
    const stop = hydrateRoot(host, h('main', null, h(either(false, () => promise), null)))
    await settle()
    expect(log).toEqual([])
    give('page')
    await settle()
    expect(host.textContent).toBe('page')
    expect(log).toEqual(MOUNTED)
    host.querySelector('p')!.click()
    stop()
    expect(log).toEqual([...MOUNTED, 'click', ...ENDED])
    expect(host.textContent).toBe('')
    expectStopped()
  })

  it('an onMount that unmounts the page: everything ends once', async () => {
    let stop = (): void => {}
    const { promise, give } = answer()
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
      await promise

      return h('p', null, 'page')
    }) as unknown as ComponentFn
    stop = await hydrated((server) => h(server ? either(true, async () => null) : Page, null))
    give(null)
    await settle()
    expect(log).toEqual(ENDED)
    expect(host.textContent).toBe('')
  })

  it('content that unmounts the page while it hydrates: onUnmount once, no onMount', async () => {
    let stop = (): void => {}
    const Quit = () => {
      stop()

      return null
    }
    const { promise, give } = answer()
    const Page = hooked((el) => promise.then(() => [h('p', { ref: el }, 'page'), h(Quit, null)]))
    stop = await hydrated((server) => h(server ? either(true, async () => null) : Page, null))
    give(null)
    await settle()
    expect(log).toEqual(['unmount'])
    expect(host.textContent).toBe('')
  })

  it('an onMount that throws goes to the console, as on mount, and the page stays', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Plain = () => {
      onMount(() => {
        throw new Error('boom')
      })

      return h('p', null, 'page')
    }
    await hydrated(() => h(Plain, null))
    expect(logged.mock.calls.map(([text]) => text)).toEqual(['[Pyreon] Error in onMount hook of <Plain>:'])
    expect(host.textContent).toBe('page')
  })
})

// Not `<KeepAlive>`: it sends nothing from the server and mounts its content in the browser.
const HYDRATED = Object.entries(PLACES).filter(([name]) => name !== 'a <KeepAlive>')

describe.each(HYDRATED)('an async component that hydrates in %s', (_, place) => {
  async function shown(body: Body) {
    const on = signal(true)
    const stop = await hydrated((server) => place(either(server, body), on))

    return { on, stop }
  }

  it('onMount when the content is there, onUnmount when it is taken away', async () => {
    const { promise, give } = answer()
    const { on, stop } = await shown(() => promise)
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
    const { on, stop } = await shown(() => promise)
    await settle()
    on.set(false)
    expect(log).toEqual(['unmount'])
    expect(host.textContent).toBe('')
    give('late')
    await settle()
    expect(host.textContent).toBe('')
    stop()
    expect(log).toEqual(['unmount'])
  })
})

