/**
 * What a component runs during a server render, measured against `solid-js`
 * 1.9.21: no `createEffect` and no `onMount`, a render effect and a computed
 * run once, and cleanups run when the render has ended.
 */
import { signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { later, lateRequests, serverRenderers } from '@pyreon/test-utils/server'
import {
  createComputed,
  createDeferred,
  createEffect,
  createMemo,
  createReaction,
  createRenderEffect,
  createResource,
  createRoot,
  createSelector,
  createSignal,
  from,
  indexArray,
  lazy,
  mapArray,
  observable,
  on,
  onCleanup,
  onMount,
  render as renderInBrowser,
} from '../index'
import { getCurrentCtx, jsx } from '../jsx-runtime'

describe.each(serverRenderers(jsx))('solid-compat in %s', (_name, render) => {
  /** What the body logs, and what it shows. */
  async function logged(body: (log: (line: string) => void) => unknown) {
    const lines: string[] = []
    const Page = () => jsx('p', { children: String(body((line) => void lines.push(line)) ?? 'page') })
    const html = await render(Page)
    await later()

    return { lines, text: /<p>(.*?)<\/p>/.exec(html.replace(/<!--.*?-->/g, ''))?.[1] }
  }

  it('runs no effect', async () => {
    const { lines, text } = await logged((log) => {
      const [n, setN] = createSignal(0)
      onMount(() => void log('mount'))
      createEffect(() => {
        log(`effect ${n()}`)
        onCleanup(() => log('cleanup'))
      })
      createEffect(on(n, () => log('on')))
      createReaction(() => log('reaction'))(() => void log(`tracked ${n()}`))
      observable(n).subscribe({ next: () => log('next') })
      setN(1)
    })

    expect(text).toBe('page')
    expect(lines).toEqual(['tracked 0'])
  })

  it('runs a render effect and a computed once, with their first value', async () => {
    const { lines } = await logged((log) => {
      const [n, setN] = createSignal(0)
      createRenderEffect((before) => {
        log(`render effect ${n()} ${before}`)

        return 'x'
      }, 'first')
      createComputed(() => log(`computed ${n()}`))
      setN(1)
      log('changed')
    })

    expect(lines).toEqual(['render effect 0 first', 'computed 0', 'changed'])
  })

  it('runs every cleanup once, when the render has ended', async () => {
    const { lines, text } = await logged((log) => {
      onCleanup(() => log('component'))
      createRenderEffect(() => onCleanup(() => log('render effect')))
      const value = from<string>((set) => {
        set('from')

        return () => log('unsubscribed')
      })
      log('body')

      return value()
    })

    expect(text).toBe('from')
    expect(lines[0]).toBe('body')
    expect(lines.slice(1).sort()).toEqual(['component', 'render effect', 'unsubscribed'])
  })

  it('computes a memo and maps a list once', async () => {
    let runs = 0
    const { text } = await logged(() => {
      const [n, setN] = createSignal(1)
      const twice = createMemo(() => {
        runs++

        return n() * 2
      })
      const mapped = mapArray(
        () => [n()],
        (item, i) => `${item}@${i()}`,
      )
      const indexed = indexArray(
        () => [n()],
        (item, i) => `${item()}@${i}`,
      )
      const selected = createSelector(n)
      const deferred = createDeferred(n)
      setN(5)

      return [twice(), mapped(), indexed(), selected(1), selected(5), deferred()].join(' ')
    })

    expect(text).toBe('2 1@0 1@0 false true 5')
    expect(runs).toBe(1)
  })

  it('still loads a resource that has a source', async () => {
    const { text } = await logged(() => {
      const [data] = createResource(
        () => 'id',
        (id: string) => `data of ${id}`,
      )

      return data()
    })

    expect(text).toBe('data of id')
  })
})

describe('a resource that is still loading, during a server render', () => {
  const loading = () => createResource(() => new Promise<{ name: string }>(() => {}))[0]

  /** What `use` makes of the resource; the page itself shows only that it loads. */
  const shows = (use: (user: ReturnType<typeof loading>) => void) => {
    const Page = () => {
      const user = loading()
      use(user)

      return jsx('p', { children: user.loading ? 'loading' : 'loaded' })
    }

    return renderToString(jsx(Page, {}))
  }

  it.each<[string, (user: ReturnType<typeof loading>) => void]>([
    ['a memo', (user) => void createMemo(() => user()?.name)],
    ['a render effect', (user) => createRenderEffect(() => void user()?.name)],
    ['a computed', (user) => createComputed(() => void user()?.name)],
    ['a reaction', (user) => createReaction(() => {})(() => void user()?.name)],
  ])('does not fail the page: %s', async (_name, use) => {
    expect(await shows(use)).toContain('<p>loading</p>')
  })

  it('lets a resource that depends on it wait', async () => {
    const load = vi.fn((name: string) => name)
    const html = await shows((user) => void createResource(() => user()?.name as string, load))

    expect(html).toContain('<p>loading</p>')
    expect(load).not.toHaveBeenCalled()
  })

  it('is undefined in what is computed from it', async () => {
    const seen: unknown[] = []
    await shows((user) => {
      const isChosen = createSelector(() => user()?.name)
      seen.push(
        createMemo(() => user()?.name ?? 'Guest')(),
        createDeferred(() => user()?.name ?? 'Guest')(),
        mapArray(() => [user()?.name ?? 'Guest'], (name) => name)(),
        isChosen('Ann'),
      )
    })

    expect(seen).toEqual(['Guest', 'Guest', ['Guest'], false])
  })

  it('is undefined when the page itself reads it', async () => {
    const seen: unknown[] = []
    await shows((user) => seen.push(user(), user()?.name ?? 'Guest'))

    expect(seen).toEqual([undefined, 'Guest'])
  })

  it('an error in a memo or a render effect fails the page, as in Solid', async () => {
    const broken = () => {
      throw new Error('broken')
    }
    for (const make of [() => createMemo(broken), () => createRenderEffect(broken)]) {
      await expect(shows(make)).rejects.toThrow('broken')
    }
  })
})

describe('solid-compat in a request, outside a component', () => {
  it('runs no effect, and every cleanup when the request ends', async () => {
    const lines: string[] = []
    await runWithRequestContext(async () => {
      createEffect(() => void lines.push('effect'))
      onCleanup(() => lines.push('cleanup'))
      mapArray(
        () => ['row'],
        (row) => {
          onCleanup(() => lines.push(`${row} cleanup`))
        },
      )()
      lines.push('request')
    })

    expect(lines).toEqual(['request', 'cleanup', 'row cleanup'])
  })

  it('a body that fails leaves no component behind', async () => {
    const report = spyOnErrors()
    const Fails = () => {
      throw new Error('no page')
    }
    await renderToString(jsx(Fails, {})).catch(() => {})
    report.mockRestore()

    expect(getCurrentCtx()).toBe(null)
  })
})

/** A source that says how many subscribers it has. */
function counted() {
  const live = { count: 0 }

  return {
    live,
    subscribe: (set: (value: string) => void) => {
      live.count++
      set('value')

      return () => void live.count--
    },
  }
}

describe('solid-compat, when the request ends', () => {
  it.each(lateRequests)('late content is cleaned up too: %s', async (_name, run) => {
    const { live, subscribe } = counted()
    const cleaned = vi.fn()
    let rendered = 0
    const Page = () => {
      rendered++
      onCleanup(cleaned)

      return jsx('p', { children: from(subscribe)() })
    }
    await run(() => jsx(Page, {}))

    expect(rendered).toBe(1)
    expect(live.count).toBe(0)
    expect(cleaned).toHaveBeenCalledTimes(1)
  })

  it('a selector follows its source and never subscribes to it', async () => {
    const chosen = signal('a')
    const seen: boolean[] = []
    const Page = () => {
      for (const isChosen of [createSelector(chosen), createRoot(() => createSelector(chosen))]) {
        seen.push(isChosen('a'), isChosen('b'))
      }

      return null
    }
    await renderToString(jsx(Page, {}))

    expect(seen).toEqual([true, false, true, false])
    expect(_hasSubscribers(chosen)).toBe(false)
  })

  it('a cleanup that throws is reported, and the others run', async () => {
    const report = spyOnErrors()
    const last = vi.fn()
    const Page = () => {
      onCleanup(() => {
        throw new Error('no goodbye')
      })
      onCleanup(last)

      return null
    }
    await renderToString(jsx(Page, {}))

    expect(last).toHaveBeenCalledTimes(1)
    expect(report.mock.calls.flat().join(' ')).toContain('no goodbye')
    report.mockRestore()
  })

  it('the code of a lazy chunk stays alive after the request that loaded it', async () => {
    const Page = lazy(() => import('./fixtures/shared-state'))
    await renderToString(jsx(Page, {}))
    const { live, seen, setSource } = await import('./fixtures/shared-state')
    setSource(1)

    expect(live.count).toBe(2)
    expect(seen).toEqual([0, 1])
  })
})

it('during a server render a root owns its cleanups, not the component around it', async () => {
  const { live, subscribe } = counted()
  const lines: string[] = []
  let dispose = () => {}
  const Page = () => {
    onCleanup(() => lines.push('component'))
    createRoot((end) => {
      dispose = end
      from(subscribe)
      onCleanup(() => lines.push('root'))
      createRoot((endInner) => {
        onCleanup(() => lines.push('inner root'))
        endInner()
      })
    })

    return null
  }
  await renderToString(jsx(Page, {}))

  expect(lines).toEqual(['inner root', 'component'])
  expect(live.count).toBe(1)
  dispose()
  expect(lines).toEqual(['inner root', 'component', 'root'])
  expect(live.count).toBe(0)
})

describe('a source in a browser', () => {
  /** Renders a component five times, then removes it; `source` runs in its body. */
  async function fiveRuns(source: () => void) {
    let runs = 0
    let again = () => {}
    const Page = () => {
      const [n, setN] = createSignal(0)
      again = () => setN(n() + 1)
      runs++
      source()

      return jsx('p', { children: 'page' })
    }
    const remove = renderInBrowser(() => jsx(Page, {}), document.createElement('div'))
    for (let i = 0; i < 4; i++) {
      again()
      await later()
    }

    return { remove, runs }
  }

  it.each<[string, (subscribe: ReturnType<typeof counted>['subscribe']) => void]>([
    ['in the body', (subscribe) => void from(subscribe)],
    [
      'in a root in the body',
      (subscribe) =>
        createRoot((dispose) => {
          from(subscribe)
          onCleanup(dispose)
        }),
    ],
    [
      'in a root that the body disposes at the end',
      (subscribe) => {
        const dispose = createRoot((end) => {
          from(subscribe)

          return end
        })
        onCleanup(dispose)
      },
    ],
  ])('has one subscription at a time, and none when the component is gone: %s', async (_name, make) => {
    const { live, subscribe } = counted()
    const { remove, runs } = await fiveRuns(() => make(subscribe))

    expect(runs).toBe(5)
    expect(live.count).toBe(1)
    remove()
    expect(live.count).toBe(0)
  })

  it('in a root outside a component ends with the root', () => {
    const { live, subscribe } = counted()
    createRoot((end) => {
      from(subscribe)
      expect(live.count).toBe(1)
      end()
    })

    expect(live.count).toBe(0)
  })
})
