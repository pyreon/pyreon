import v8 from 'node:v8'
import vm from 'node:vm'
import type { ComponentFn, VNode, VNodeChild } from '@pyreon/core'
import { createContext, ErrorBoundary, For, h, provide, pushContext, Suspense, useContext } from '@pyreon/core'
import type { Computed } from '@pyreon/reactivity'
import { computed, effectScope, linked, signal } from '@pyreon/reactivity'
import { describe, expect, test, vi } from 'vitest'
import { renderToStream, renderToString, runWithRequestContext } from '../index'

/**
 * A computed created during a render resolves context at its creation place (#5360; the hydration side is in
 * runtime-dom's `computed-context-hydration.test.ts`). These cover what only a server has: requests.
 */
const User = createContext('nobody')

const As = (p: { user: string; children?: VNodeChild }): VNodeChild => {
  provide(User, p.user)
  return p.children
}

async function collectGarbage(): Promise<void> {
  v8.setFlagsFromString('--expose-gc')
  const gc = vm.runInNewContext('gc') as () => void
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 0))
    gc()
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 1))

describe('computed context across requests', () => {
  test('interleaved requests each resolve their own value', async () => {
    const page = (user: string): VNodeChild => {
      const Mid = (async () => {
        const label = computed(() => useContext(User))
        await tick()
        return h(As, { user: 'nested' }, h('p', null, () => label()))
      }) as unknown as ComponentFn

      return h(As, { user }, h(Mid, null))
    }
    const users = Array.from({ length: 40 }, (_, i) => `user-${i}`)
    const pages = await Promise.all(users.map((u) => renderToString(h(() => page(u), null))))

    pages.forEach((html, i) => expect(html).toContain(`>user-${i}<`))
  })

  test('evaluated by another request, a computed of an open one resolves there and keeps nothing', async () => {
    const n = signal(0)
    let shared: Computed<string> | undefined
    const Reader = (): VNodeChild => {
      shared ??= computed(() => `${useContext(User)}${n()}`)
      return h('p', null, () => shared!())
    }
    let release!: () => void
    const open = new Promise<void>((r) => (release = r))
    // The first request stays open while the second reads the computed.
    const first = runWithRequestContext(async () => {
      const html = await renderToString(h(As, { user: 'anna' }, h(Reader, null)))
      await open
      return html
    })
    await tick()
    n.set(1)
    expect(await renderToString(h(As, { user: 'ben' }, h(Reader, null)))).toContain('ben1')
    release()
    expect(await first).toContain('anna0')
  })

  test.each([false, true])('kept after its request, it holds nothing of the visitor (read in the page: %s)', async (read) => {
    const kept: Computed<unknown>[] = []
    const visitors: WeakRef<object>[] = []
    const Profile = createContext<object | null>(null)
    const Page = (): VNodeChild => {
      const visitor = {}
      visitors.push(new WeakRef(visitor))
      provide(Profile, visitor)
      const own = computed(() => useContext(Profile))
      kept.push(own)
      if (read) expect(own() === visitor).toBe(true)

      return h('p', null)
    }
    for (let i = 0; i < 20; i++) await renderToString(h(Page, null))
    await collectGarbage()
    expect(kept).toHaveLength(20)
    // The last frame may still sit in a register.
    expect(visitors.filter((v) => v.deref() !== undefined).length).toBeLessThanOrEqual(1)
  })

  test('disposed before its first read, it resolves where it is read', async () => {
    const Reader = (p: { label: Computed<string> }): VNodeChild => h('p', null, p.label())
    const page = (stop: boolean) => (): VNodeChild => {
      provide(User, 'maker')
      const label = computed(() => useContext(User))
      if (stop) label.dispose()

      return h(As, { user: 'reader' }, h(Reader, { label }))
    }
    expect(await renderToString(h(page(false), null))).toContain('>maker<')
    expect(await renderToString(h(page(true), null))).toContain('>reader<')
  })

  test.each([false, true])('kept in a scope that outlives the request, it holds nothing either (read in the page: %s)', async (read) => {
    const kept: Computed<unknown>[] = []
    const visitors: WeakRef<object>[] = []
    const Profile = createContext<object | null>(null)
    const Page = (): VNodeChild => {
      const visitor = {}
      visitors.push(new WeakRef(visitor))
      provide(Profile, visitor)
      const own = effectScope().runInScope(() => computed(() => useContext(Profile)))
      kept.push(own)
      if (read) expect(own() === visitor).toBe(true)

      return h('p', null)
    }
    for (let i = 0; i < 20; i++) await renderToString(h(Page, null))
    await collectGarbage()
    expect(kept).toHaveLength(20)
    expect(visitors.filter((v) => v.deref() !== undefined).length).toBeLessThanOrEqual(1)
    // Its place is gone: outside every request nobody provides a visitor, in another one that one does.
    expect(kept.every((own) => own() === null)).toBe(true)
    const next = {}
    const Next = (): VNodeChild => {
      provide(Profile, next)

      return String(kept.every((own) => own() === next))
    }
    expect(await renderToString(h(Next, null))).toBe('true')
  })

  test('a computed created before the render (a loader) resolves where it is read', async () => {
    const html = await runWithRequestContext(async () => {
      const label = computed(() => useContext(User))
      return renderToString(h(As, { user: 'anna' }, h('p', null, () => label())))
    })
    expect(html).toContain('anna')
  })

  test('one frame Map pushed at two places resolves the ancestors of each', async () => {
    const shared = new Map<symbol, unknown>([[Symbol('x'), 1]])
    const Both = (): VNodeChild => {
      pushContext(shared)
      return h(Leaf, null)
    }
    const Leaf = (): VNodeChild => h('p', null, computed(() => useContext(User)))
    const html = await renderToString(
      h('div', null, h(As, { user: 'anna' }, h(Both, null)), h(As, { user: 'ben' }, h(Both, null))),
    )
    expect(html).toContain('anna')
    expect(html).toContain('ben')
  })
})

/** Where it is created does not matter: a computed that reads context holds one value per request. */
describe('each request gets its own value', () => {
  const users = Array.from({ length: 12 }, (_, i) => `user-${i}`)
  const text = (html: string): string => html.replace(/<script[\s\S]*?<\/script>|<[^>]*>/g, '')
  const outputs: Record<string, (page: VNodeChild) => Promise<string>> = {
    string: (page) => renderToString(h(() => page, null)),
    stream: (page) => new Response(renderToStream(h(() => page, null)).pipeThrough(new TextEncoderStream())).text(),
  }
  const orders: Record<string, (render: (user: string) => Promise<string>) => Promise<string[]>> = {
    'one after the other': async (render) => {
      const out: string[] = []
      for (const user of users) out.push(await render(user))

      return out
    },
    'at the same time': (render) => Promise.all(users.map(render)),
  }
  type Read = () => unknown
  /** Each makes a fresh `setup`, which a component below the provider calls in every request. */
  const kinds: Record<string, () => () => Read> = {
    'made at module level': () => {
      const name = computed(() => useContext(User))

      return () => name
    },
    'made by the component': () => () => computed(() => useContext(User)),
    'made by the component of the first request, and kept': () => {
      let name: Read | undefined

      return () => (name ??= computed(() => useContext(User)))
    },
    'at module level over one that a component made': () => {
      let name: Read | undefined
      const over = computed(() => name!())

      return () => {
        name ??= computed(() => useContext(User))

        return over
      }
    },
    'a linked signal that a component made, and kept': () => {
      let name: Read | undefined

      return () => (name ??= linked(() => useContext(User)))
    },
  }

  for (const [kind, make] of Object.entries(kinds)) {
    for (const [output, toHtml] of Object.entries(outputs)) {
      for (const [order, run] of Object.entries(orders)) {
        test(`${kind}: ${output}, ${order}`, async () => {
          const setup = make()
          const Reader = (async () => {
            const read = setup()
            await tick()

            // Read below a nearer provider, and twice: a kept value would show.
            return h('p', null, () => `${String(read())} ${String(read())}`)
          }) as unknown as ComponentFn
          const pages = await run((user) => toHtml(h(As, { user }, h(Reader, null))))

          expect(pages.map(text)).toEqual(users.map((user) => `${user} ${user}`))
        })
      }
    }
  }

  test('read below a nearer provider, one made by the component keeps its place in every request', async () => {
    const Mid = (): VNodeChild => {
      const label = computed(() => useContext(User))

      return h(As, { user: 'nearer' }, h('p', null, () => label()))
    }
    const pages = await Promise.all(users.map((user) => renderToString(h(As, { user }, h(Mid, null)))))
    expect(pages.map(text)).toEqual(users)
  })

  test('a linked signal that a component made starts afresh in each request', async () => {
    let kept: Read | undefined
    const Reader = (): VNodeChild => {
      kept ??= linked<string, string>(
        () => useContext(User),
        (user, previous) => (previous === undefined ? user : `${user} after another`),
      )

      return h('p', null, () => kept!() as string)
    }
    const pages: string[] = []
    for (const user of users) pages.push(text(await renderToString(h(As, { user }, h(Reader, null)))))
    expect(pages).toEqual(users)
  })

  test('it starts afresh in requests that are open at the same time', async () => {
    let kept: Read | undefined
    const Reader = (async () => {
      const read = (kept ??= linked<string, string>(
        () => useContext(User),
        (user, previous) => (previous === undefined ? user : `${user} after another`),
      ))
      await tick()

      return h('p', null, () => read() as string)
    }) as unknown as ComponentFn
    const pages = await Promise.all(users.map((user) => renderToString(h(As, { user }, h(Reader, null)))))
    expect(pages.map(text)).toEqual(users)
  })

  const Broken = (): VNodeChild => {
    throw new Error('broken')
  }
  // A function in the page runs where it stands, so what it makes belongs to that place.
  const make = (): VNode => {
    const label = computed(() => useContext(User))

    return h(As, { user: 'nearer' }, h('p', null, () => label()))
  }
  const places: Record<string, () => VNodeChild> = {
    'the only child of an element': () => h('div', null, make),
    'one of several children': () => h('div', null, '', make),
    'the content of a <Suspense>': () => h(Suspense, { fallback: null }, make),
    'what a component returns': () => h(() => make, null),
    'the content of an <ErrorBoundary>': () => h(ErrorBoundary, { fallback: () => null }, make),
    'the fallback of an <ErrorBoundary>': () => h(ErrorBoundary, { fallback: make }, h(Broken, null)),
    'a row of a list': () => h(For, { each: [1], by: (n: unknown) => n as number, children: make }),
    'the source of a list': () => {
      let label: Read | undefined
      const each = (): number[] => {
        label ??= computed(() => useContext(User))

        return [1]
      }

      return h(For, { each, by: (n: unknown) => n as number, children: () => h(As, { user: 'nearer' }, h('p', null, () => label!() as string)) })
    },
    'a prop of an element': () => {
      let label: Read | undefined
      const title = (): string => {
        label ??= computed(() => useContext(User))

        return 'title'
      }

      return h('div', { title }, h(As, { user: 'nearer' }, h('p', null, () => label!() as string)))
    },
  }
  for (const [output, toHtml] of Object.entries(outputs)) {
    test.each(Object.entries(places))(`made by a function that is %s, it keeps that place: ${output}`, async (_name, place) => {
      expect(text(await toHtml(h(As, { user: 'anna' }, place())))).toBe('anna')
    })
  }

  test('made by a function that is the fallback of a <Suspense>, it keeps that place: stream', async () => {
    const page = h(As, { user: 'anna' }, h(Suspense, { fallback: make }, h('i', null)))
    expect(text(await outputs.stream!(page))).toBe('anna')
  })

  test('made by a function that is the whole page, it is above every provider', async () => {
    expect(text(await renderToString(make as never))).toBe('nobody')
    expect(text(await new Response(renderToStream(make as never).pipeThrough(new TextEncoderStream())).text())).toBe('nobody')
  })

  test.each([
    ['', undefined],
    [' with `equals`, which the write itself evaluates', { equals: Object.is }],
  ])('made by a component, it keeps its place when a component under a nearer provider writes%s', async (_name, options) => {
    const n = signal(0)
    const App = (): VNodeChild => {
      const label = computed(() => `${useContext(User)}${n()}`, options)
      const Writer = (): VNodeChild => {
        n.set(1)

        return h('i', null, label())
      }

      return h('p', null, label(), h(As, { user: 'nearer' }, h(Writer, null)), () => label())
    }
    expect(text(await renderToString(h(As, { user: 'anna' }, h(App, null))))).toBe('anna0anna1anna1')
  })

  test('made at module level, it follows its reader when a source changes, as in a browser', async () => {
    const n = signal(0)
    const label = computed(() => `${useContext(User)}${n()}`)
    const First = (): VNodeChild => h('p', null, label())
    const Second = (): VNodeChild => {
      n.set(1)

      return h('p', null, label())
    }
    const page = h('div', null, h(As, { user: 'anna' }, h(First, null)), h(As, { user: 'ben' }, h(Second, null)))
    expect(text(await renderToString(page))).toBe('anna0ben1')
  })

  test('it is evaluated once in each request', async () => {
    let runs = 0
    const Reader = (): VNodeChild => {
      const label = computed(() => {
        runs++

        return useContext(User)
      })

      return h('p', null, () => `${label()}${label()}`)
    }
    for (const user of users) await renderToString(h(As, { user }, h(Reader, null)))
    expect(runs).toBe(users.length)
  })

  test('outside every request it answers with the default, before and after', async () => {
    let kept: Read | undefined
    const Reader = (): VNodeChild => {
      kept ??= computed(() => useContext(User))

      return h('p', null, () => kept!() as string)
    }
    await renderToString(h(As, { user: 'anna' }, h(Reader, null)))
    expect(kept!()).toBe('nobody')
    expect(text(await renderToString(h(As, { user: 'ben' }, h(Reader, null))))).toBe('ben')
    expect(kept!()).toBe('nobody')
  })
})

test('a signal the page hands over is read without an argument, which it would warn about', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const word = signal('a')
    const page = () => h('div', { title: word }, word, h('input', { value: word, defaultValue: word }), h(Suspense, { fallback: word }, word))
    expect(await renderToString(h(page, null))).toContain('title="a"')
    const streamed = await new Response(renderToStream(h(page, null)).pipeThrough(new TextEncoderStream())).text()
    expect(streamed).toContain('title="a"')
    expect(warn.mock.calls).toEqual([])
  } finally {
    warn.mockRestore()
  }
})
