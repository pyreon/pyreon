/**
 * A resource below `<Suspense>`, measured against `solid-js` 1.9.21: the server
 * sends its data, string and stream, and a new page in a browser shows the
 * fallback until the data is there. A component body runs again on every update
 * here, so what counts is that it is one instance with one request.
 */
import { nativeCompat, type VNode, type VNodeChild } from '@pyreon/core'
import { renderCounter, settle } from '@pyreon/test-utils/render-counter'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { later, serverRenderers } from '@pyreon/test-utils/server'
import {
  type Component,
  createContext,
  createEffect,
  createMemo,
  createRenderEffect,
  createResource,
  createRoot,
  createSignal,
  ErrorBoundary,
  hydrate,
  lazy,
  on,
  onMount,
  render,
  type Resource,
  type Setter,
  Show,
  startTransition,
  Suspense,
  useContext,
  useTransition,
} from '../index'
import { jsx } from '../jsx-runtime'

interface User {
  id: number
  name: string
}

const requests = renderCounter()
let page: HTMLElement

/** A request that takes a few milliseconds. */
const ask = async <T>(answer: T, ms = 5): Promise<T> => {
  requests.hit()
  await later(ms)

  return answer
}

const user = (ms?: number): Resource<User> =>
  createResource(() => ask({ id: 1, name: 'Ann' }, ms))[0]

const fails = (): Resource<User> =>
  createResource(async (): Promise<User> => {
    await later()
    throw new Error('no user')
  })[0]

const p = (children: VNodeChild): VNode => jsx('p', { children })

const within = (children: VNodeChild): VNode =>
  jsx(Suspense, { fallback: jsx('i', { children: 'wait' }), children })

const caught = (children: VNodeChild): VNode =>
  jsx(ErrorBoundary, {
    fallback: (err: unknown) => jsx('b', { children: (err as Error).message }),
    children,
  })

const below =
  (Page: Component): Component =>
  () =>
    within(jsx(Page, {}))

const plain = (html: string) => html.replace(/<!--.*?-->/gs, '')

/** What the page shows now, and after each change until all requests are answered. */
const phases = async (): Promise<string[]> => {
  const seen = [plain(page.innerHTML)]
  for (let i = 0; i < 25; i++) {
    await later(2)
    const now = plain(page.innerHTML)
    if (now !== seen.at(-1)) seen.push(now)
  }

  return seen
}

/** The server's page in a document, after its own scripts have run (they put streamed content in place). */
const load = (html: string): void => {
  page.innerHTML = html
  const scripts = [...page.querySelectorAll('script')]
  for (const script of scripts) script.remove()
  // oxlint-disable-next-line no-new-func
  new Function(scripts.map((script) => script.textContent).join(';\n'))()
}

beforeEach(() => {
  requests.reset()
  page = document.createElement('div')
  document.body.append(page)
})

afterEach(() => page.remove())

const Name = createContext('nobody')

/** [what the page reads, the page, what it shows, its requests, what it shows without the data] */
const pages: [string, Component, string, number, string][] = [
  ['the value', () => p(createResource(() => ask('Ann'))[0]()), 'Ann', 1, ''],
  ['u()?.name', () => p(user()()?.name), 'Ann', 1, ''],
  ["u()?.name ?? 'Guest'", () => p(user()()?.name ?? 'Guest'), 'Ann', 1, 'Guest'],
  ['`latest`', () => p(user().latest?.name), 'Ann', 1, ''],
  [
    'a memo',
    () => {
      const who = user()
      const name = createMemo(() => who()?.name ?? 'Guest')

      return p(name())
    },
    'Ann',
    1,
    'Guest',
  ],
  [
    'a resource that depends on it',
    () => {
      const who = user()
      const [posts] = createResource(
        () => who()?.id,
        (id: number) => ask(`posts of ${id}`),
      )

      return p(posts())
    },
    'posts of 1',
    2,
    '',
  ],
  [
    'two, one slower',
    () => {
      const [fast, slow] = [user(), user(15)]

      return p([fast()?.name, slow()?.name])
    },
    'AnnAnn',
    2,
    '',
  ],
  [
    'it in a function child',
    () => {
      const who = user()

      return p(() => who()?.name)
    },
    'Ann',
    1,
    '',
  ],
  [
    'it in a child component',
    () => {
      const who = user()

      return p(jsx(() => who()?.name, {}))
    },
    'Ann',
    1,
    '',
  ],
  [
    'it for a context',
    () => {
      const Child = () => useContext(Name)

      return p(
        jsx(Name.Provider as Component, {
          value: user()()?.name ?? 'Guest',
          children: jsx(Child, {}),
        }),
      )
    },
    'Ann',
    1,
    'Guest',
  ],
]

/** The component that reads the resource makes the boundary itself. */
const Own = (): VNodeChild => {
  const who = user()

  return jsx('main', { children: within(p(who()?.name)) })
}

describe.each(serverRenderers(jsx))('a resource below <Suspense>, %s', (name, renderPage) => {
  const streamed = name === 'renderToStream'

  it.each(pages)('is sent with the page that reads %s', async (_name, Page, text, asked) => {
    load(await renderPage(below(Page)))
    expect(plain(page.innerHTML)).toBe(`<p>${text}</p>`)
    expect(requests.count()).toBe(asked)
  })

  it('shows the fallback first where the page is streamed', async () => {
    expect((await renderPage(below(() => p(user()()?.name)))).includes('wait')).toBe(streamed)
  })

  it('is sent with a boundary the component makes itself', async () => {
    load(await renderPage(Own))
    expect(plain(page.innerHTML)).toBe('<main><p>Ann</p></main>')
    expect(requests.count()).toBe(1)
  })

  it('knows its context when it goes on with the data', async () => {
    const Page = () => {
      const who = user()

      return p(`${useContext(Name)} ${who()?.name}`)
    }
    const Provider = Name.Provider as Component
    const App = () => within(jsx(Provider, { value: 'Hello', children: jsx(Page, {}) }))
    load(await renderPage(App))
    expect(plain(page.innerHTML)).toBe('<p>Hello Ann</p>')
    hydrate(() => jsx(App, {}), page)
    expect(await phases()).toEqual(['<p>Hello Ann</p>'])
  })

  it('does not hold up a page without a boundary', async () => {
    const html = await renderPage(() => {
      const who = user()

      return p(who.loading ? 'loading' : who()?.name)
    })
    expect(html).toContain('<p>loading</p>')
  })

  it('that fails shows the ErrorBoundary', async () => {
    const error = spyOnErrors()
    load(await renderPage(() => within(caught(jsx(() => p(fails()()?.name), {})))))
    expect(plain(page.innerHTML)).toBe('<b>no user</b>')
    error.mockRestore()
  })

  it('is adopted by the browser: the same nodes, no fallback, effects with their content', async () => {
    const mounts: unknown[] = []
    const App = below(() => {
      const who = user()
      let el: Element | undefined
      onMount(() => void mounts.push(el?.isConnected))

      return jsx('p', { ref: (node: Element) => (el = node), children: who()?.name })
    })
    load(await renderPage(App))
    const node = page.querySelector('p')
    expect(node?.textContent).toBe('Ann')

    const stop = hydrate(() => jsx(App, {}), page)
    expect(await phases()).toEqual(['<p>Ann</p>'])
    expect(page.querySelector('p')).toBe(node)
    expect(mounts).toEqual([true])

    stop()
    expect(page.textContent).toBe('')
  })

  it('does not go on when the page is gone before the data is there', async () => {
    const runs = renderCounter()
    const App = below(() => {
      runs.hit()

      return p(user()()?.name)
    })
    load(await renderPage(App))
    runs.reset()
    hydrate(() => jsx(App, {}), page)()
    await phases()
    expect(runs.count()).toBe(1)
  })

  it('is adopted by the browser below a boundary the component makes itself', async () => {
    load(await renderPage(Own))
    const nodes = [...page.querySelectorAll('main, p')]
    hydrate(() => jsx(Own, {}), page)
    expect(await phases()).toEqual(['<main><p>Ann</p></main>'])
    expect([...page.querySelectorAll('main, p')].every((el, i) => el === nodes[i])).toBe(true)
  })

  it('is adopted by the browser when the boundary is the page', async () => {
    const clicks = renderCounter()
    const Page = () => jsx('p', { onClick: () => clicks.hit(), children: user()()?.name })
    // A component that adds nothing: the server renders the boundary itself.
    const Root = nativeCompat(() => within(jsx(Page, {})))
    load(await renderPage(Root))
    const node = page.querySelector('p')
    const stop = hydrate(() => within(jsx(Page, {})), page)
    expect(await phases()).toEqual(['<p>Ann</p>'])
    node?.click()
    expect([page.querySelector('p') === node, clicks.count()]).toEqual([true, 1])

    stop()
    expect(page.textContent).toBe('')
  })

  // The browser has the data already, so nothing in it waits as the server did.
  it.each<[string, (content: VNodeChild) => VNode]>([
    ['below a boundary', (content) => within(jsx(() => content as VNode, {}))],
    ['in an element', (content) => jsx('main', { children: within(content) })],
    ['with a neighbour', (content) => within([content, jsx('u', { children: 'u' })])],
  ])('is adopted with the data in a cache, %s', async (_name, around) => {
    let cache: User | undefined
    let rename = (_user: User) => {}
    const clicks = renderCounter()
    const Name = () => {
      const [who, { mutate }] = createResource(() => cache ?? ask({ id: 1, name: 'Ann' }))
      rename = mutate

      return [jsx(Late, {}), jsx('p', { onClick: () => clicks.hit(), children: who()?.name })]
    }
    // Async on both sides, as a component of `lazy()` data loading may be.
    const Late = nativeCompat(async () => {
      await later()

      return jsx('b', { onClick: () => clicks.hit(), children: 'late' })
    }) as unknown as Component
    const App = () => around(jsx(Name, {}))
    load(await renderPage(App))
    const nodes = [...page.querySelectorAll('*')]
    expect(plain(page.innerHTML)).toContain('<b>late</b><p>Ann</p>')
    cache = { id: 1, name: 'Ann' }
    const stop = hydrate(() => jsx(App, {}), page)
    await phases()
    expect([...page.querySelectorAll('*')].every((el, i) => el === nodes[i])).toBe(true)
    for (const node of page.querySelectorAll<HTMLElement>('b, p')) node.click()
    expect(clicks.count()).toBe(2)
    rename({ id: 1, name: 'Bob' })
    await phases()
    expect(plain(page.innerHTML)).toContain('<b>late</b><p>Bob</p>')

    stop()
    expect(page.textContent).toBe('')
  })
})

describe('a resource below <Suspense>, in a browser', () => {
  it.each(pages)(
    'shows the fallback, then the page that reads %s',
    async (_name, Page, text, asked) => {
      render(() => jsx(below(Page), {}), page)
      expect(await phases()).toEqual(['<i>wait</i>', `<p>${text}</p>`])
      expect(requests.count()).toBe(asked)
    },
  )

  it.each(pages)(
    'without a boundary, shows the page that reads %s',
    async (_name, Page, text, asked, first) => {
      render(() => jsx(Page, {}), page)
      const seen = await phases()
      expect([seen[0], seen.at(-1)]).toEqual([`<p>${first}</p>`, `<p>${text}</p>`])
      expect(requests.count()).toBe(asked)
    },
  )

  it('shows the fallback of a boundary the component makes itself', async () => {
    render(() => jsx(Own, {}), page)
    expect(await phases()).toEqual(['<main><i>wait</i></main>', '<main><p>Ann</p></main>'])
    expect(requests.count()).toBe(1)
  })

  it('shows no fallback for a page that only looks at `loading`', async () => {
    const Page = () => {
      const who = user()

      return p(who.loading ? 'loading' : who()?.name)
    }
    render(() => jsx(below(Page), {}), page)
    expect(await phases()).toEqual(['<p>loading</p>', '<p>Ann</p>'])
  })

  it.each<[string, (Page: Component) => VNode, string]>([
    ['below a boundary', (Page) => caught(within(jsx(Page, {}))), '<i>wait</i>'],
    ['without one', (Page) => caught(jsx(Page, {})), '<p></p>'],
  ])('that fails shows the ErrorBoundary, %s', async (_name, around, first) => {
    render(() => around(() => p(fails()()?.name)), page)
    expect(await phases()).toEqual([first, '<b>no user</b>'])
  })

  it('no longer keeps the boundary waiting once it is removed', async () => {
    const [shown, setShown] = createSignal(true)
    const Late = () => p(user(40)()?.name)
    render(
      () => within([jsx('b', { children: 'here' }), () => (shown() ? jsx(Late, {}) : null)]),
      page,
    )
    expect(page.innerHTML).toContain('wait')
    setShown(false)
    await settle()
    expect(plain(page.innerHTML)).toBe('<b>here</b>')
  })

  /** The texts are those of `solid-js` 1.9.21. */
  it.each<[string, (user: Resource<User>) => VNode, string[]]>([
    ['a component that reads a resource from above it: the resource is still asked for', (user) => jsx(() => p(user()?.name), {}), ['<i>wait</i>', '<i>wait</i>', '<main><b>next</b></main>']],
    ['a function that reads it: the same', (user) => p(() => user()?.name), ['<i>wait</i>', '<i>wait</i>', '<main><b>next</b></main>']],
    ['a lazy() component: nobody asks any more', () => jsx(lazy(() => new Promise<never>(() => {})), {}), ['<i>wait</i>', '<main><b>next</b></main>', '<main><b>next</b></main>']],
  ])('is waited for or not, once it leaves: %s', async (_name, reads, texts) => {
    let leave!: () => void
    const Inner = (props: { user: Resource<User> }) => {
      const [on, set] = createSignal(true)
      leave = () => set(false)

      return jsx('main', { children: on() ? reads(props.user) : jsx('b', { children: 'next' }) })
    }
    // The test says when the answer is there: on a slow machine 5 ms of waiting can be more than the 20 of a request.
    let answer!: (user: User) => void
    const asked = new Promise<User>((resolve) => (answer = resolve))
    const Above = () => within(jsx(Inner, { user: createResource(() => asked)[0] }))
    const stop = render(() => jsx(Above, {}), page)
    await Promise.resolve()
    const seen = [plain(page.innerHTML)]
    leave()
    await later(5)
    seen.push(plain(page.innerHTML))
    answer({ id: 1, name: 'Ann' })
    await later(5)
    seen.push(plain(page.innerHTML))
    expect(seen).toEqual(texts)
    stop()
  })

  it('leaves nothing when it is removed before the answer', async () => {
    const stop = render(
      () =>
        jsx(
          below(() => p(user()()?.name)),
          {},
        ),
      page,
    )
    stop()
    await settle()
    expect(await phases()).toEqual([''])
  })
})

/** What `solid-js` 1.9.21 shows after the first answer, when more is asked for. */
describe('a resource that asks again', () => {
  type Ask = { set: Setter<number | false>; refetch: () => void }
  type Read = (u: Resource<string>) => VNodeChild
  const value: Read = (u) => `${u()} ${u.state}`
  const latest: Read = (u) => `${u.latest} ${u.state}`
  const later8 = (fn: () => void) => void setTimeout(fn, 8)

  it.each<[string, Read, (again: Ask) => void, inSuspense: string[], bare: string[]]>([
    [
      'refetch',
      value,
      (a) => a.refetch(),
      ['v1 ready', 'wait', 'v1 ready'],
      ['v1 ready', 'v1 refreshing', 'v1 ready'],
    ],
    [
      'refetch, read by latest',
      latest,
      (a) => a.refetch(),
      ['v1 ready', 'v1 refreshing', 'v1 ready'],
      ['v1 ready', 'v1 refreshing', 'v1 ready'],
    ],
    [
      'refetch in a transition',
      value,
      (a) => startTransition(a.refetch),
      ['v1 ready', 'v1 refreshing', 'v1 ready'],
      ['v1 ready', 'v1 refreshing', 'v1 ready'],
    ],
    [
      'another source',
      value,
      (a) => a.set(2),
      ['v1 ready', 'wait', 'v2 ready'],
      ['v1 ready', 'v1 refreshing', 'v2 ready'],
    ],
    [
      'another source in useTransition',
      value,
      (a) => useTransition()[1](() => a.set(2)),
      ['v1 ready', 'v1 refreshing', 'v2 ready'],
      ['v1 ready', 'v1 refreshing', 'v2 ready'],
    ],
    [
      'two sources, the second before the answer',
      value,
      (a) => (a.set(2), later8(() => a.set(3))),
      ['v1 ready', 'wait', 'v3 ready'],
      ['v1 ready', 'v1 refreshing', 'v3 ready'],
    ],
    [
      'a source that is gone before the answer',
      value,
      (a) => (a.set(2), later8(() => a.set(false))),
      ['v1 ready', 'wait', 'v1 ready'],
      ['v1 ready', 'v1 refreshing', 'v1 ready'],
    ],
    ['no source', value, (a) => a.set(false), ['v1 ready'], ['v1 ready']],
    [
      'a source that fails',
      value,
      (a) => a.set(-1),
      ['v1 ready', 'wait', 'no -1'],
      ['v1 ready', 'v1 refreshing', 'no -1'],
    ],
  ])('%s', async (_name, read, again, inSuspense, bare) => {
    for (const [around, expected] of [
      [within, inSuspense],
      [(content: VNodeChild) => content, bare],
    ] as const) {
      let ask: Ask | undefined
      const Page = () => {
        const [id, set] = createSignal<number | false>(1)
        const [u, { refetch }] = createResource(id, async (n: number) => {
          await later(15)
          if (n < 0) throw new Error(`no ${n}`)

          return `v${n}`
        })
        ask = { set, refetch }

        return p(read(u))
      }
      const stop = render(() => caught(around(jsx(Page, {}))), page)
      await phases()
      if (ask) again(ask)
      expect((await phases()).map((html) => html.replace(/<.*?>/g, ''))).toEqual(expected)
      stop()
    }
  })

  it('shows its error until the next answer', async () => {
    let refetch = (): void => {}
    let first = true
    const Page = () => {
      const [u, actions] = createResource(async () => {
        await later()
        if (!first) return 'Ann'
        first = false
        throw new Error('no user')
      })
      refetch = actions.refetch

      return p(u.error ? u.error.message : u())
    }
    render(() => jsx(below(Page), {}), page)
    expect(await phases()).toEqual(['<i>wait</i>', '<p>no user</p>'])
    refetch()
    expect(await phases()).toEqual(['<p>no user</p>', '<p>Ann</p>'])
  })

  it.each<[string, boolean, string]>([
    ['its next value', false, '<p>Ann</p>'],
    ['its error', true, '<b>offline</b>'],
  ])('is waited for by a memo, which gives %s', async (_name, fails, end) => {
    let refetch = (): void => {}
    let offline = false
    const Page = () => {
      const [u, actions] = createResource(async () => {
        await later()
        if (offline) throw new Error('offline')

        return 'Ann'
      })
      refetch = actions.refetch

      return p(createMemo(() => u())())
    }
    const reported = spyOnErrors()
    render(() => caught(within(jsx(Page, {}))), page)
    expect(await phases()).toEqual(['<i>wait</i>', '<p>Ann</p>'])
    offline = fails
    refetch()
    expect(await phases()).toEqual(['<i>wait</i>', end])
    reported.mockRestore()
  })

  // Solid shows the `<ErrorBoundary>`. Here an error of an accessor in an update is only reported.
  it.each<[string, (u: Resource<string>) => VNodeChild, string]>([
    ['a function child', (u) => p(() => u()), '<p>Ann</p>'],
    ['an attribute', (u) => jsx('p', { title: () => u() }), '<p title="Ann"></p>'],
    [
      'a memo',
      (u) => {
        const name = createMemo(() => u())

        return p(() => name())
      },
      '<p>Ann</p>',
    ],
  ])('that failed no longer shows the fallback, and goes on: read by %s', async (_name, read, answered) => {
    const reported = spyOnErrors()
    let refetch = (): void => {}
    let offline = true
    const Page = () => {
      const [u, actions] = createResource(async () => {
        await later()
        if (offline) throw new Error('offline')

        return 'Ann'
      })
      refetch = actions.refetch

      return read(u)
    }
    render(() => jsx(below(Page), {}), page)
    expect(await phases()).toEqual(['<i>wait</i>', ''])
    expect(reported).toHaveBeenCalled()
    offline = false
    refetch()
    expect((await phases()).slice(-2)).toEqual(['<i>wait</i>', answered])
    reported.mockRestore()
  })

  const after = (fn: () => void) =>
    createEffect(() => {
      createEffect(() => {})
      fn()
    })

  it.each<[string, (fn: () => void) => void, seen: unknown[], waits: string[]]>([
    ['an effect', createEffect, [undefined, 'Ann'], []],
    ['an effect that made another one', after, [undefined, 'Ann'], []],
    ['an effect with `on`', (fn) => createEffect(on(() => 0, fn)), [undefined], []],
    ['onMount', onMount, [undefined], []],
    ['a render effect', createRenderEffect, [undefined, 'Ann'], ['<i>wait</i>']],
  ])('read by %s: does the page wait', async (_name, run, expected, waits) => {
    const seen: unknown[] = []
    let refetch = (): void => {}
    const Page = () => {
      const [u, actions] = createResource(() => ask('Ann'))
      refetch = actions.refetch
      run(() => void seen.push(u()))

      return p('page')
    }
    render(() => jsx(below(Page), {}), page)
    expect(await phases()).toEqual([...waits, '<p>page</p>'])
    refetch()
    expect(await phases()).toEqual([...waits, '<p>page</p>'])
    expect([...new Set(seen)]).toEqual(expected)
  })

  it('a page that an effect opens waits', async () => {
    const [open, setOpen] = createSignal(false)
    const Page = () => p(user()()?.name)
    render(() => within(jsx(Show, { when: open, children: () => jsx(Page, {}) })), page)
    createRoot(() => createEffect(() => void setOpen(true)))
    expect(await phases()).toEqual(['<i>wait</i>', '<p>Ann</p>'])
  })

  it('is waited for by the boundary a kept component is below now', async () => {
    let refetch = (): void => {}
    let again = (): void => {}
    const Page = () => {
      const [u, actions] = createResource(() => ask(`v${requests.count() + 1}`))
      refetch = actions.refetch
      const name = createMemo(() => u())

      return p(() => name())
    }
    const Parent = () => {
      const [n, set] = createSignal(0)
      again = () => void set(n() + 1)

      return within(jsx(Page, {}))
    }
    render(() => jsx(Parent, {}), page)
    await phases()
    again()
    await phases()
    refetch()
    again()
    expect(await phases()).toEqual(['<i>wait</i>', '<p>v2</p>'])
  })

  it('is not waited for when the memo no longer reads it', async () => {
    const [shown, setShown] = createSignal(true)
    let again = (): void => {}
    const Page = () => {
      const [u] = createResource(() => new Promise<string>(() => {}))

      return p(createMemo(() => (shown() ? u() : 'nobody'))())
    }
    const Parent = () => {
      const [n, set] = createSignal(0)
      again = () => void set(n() + 1)

      return within(jsx(Page, {}))
    }
    render(() => jsx(Parent, {}), page)
    expect(await phases()).toEqual(['<i>wait</i>'])
    setShown(false)
    again()
    expect((await phases()).at(-1)).toBe('<p>nobody</p>')
  })

  const Shown = (props: Record<string, unknown>) => p((props.u as Resource<string>)())

  // The old code asked without end, so the last request here has no answer.
  const once = () => jsx(Shown, { u: createResource(() => (requests.count() > 9 ? new Promise(() => {}) : ask('Ann')))[0] })

  // A write never throws a reader's error: it is reported once, and the old page stays.
  it('an error of the page itself is reported, and whoever asked goes on', () => {
    const errors = spyOnErrors()
    const [u, { mutate, refetch }] = createResource(() => 'Ann')
    mutate('Bob')
    const Page = () =>
      p(() => {
        if (u() === 'Ann') throw new Error('a mistake')

        return 'Bob'
      })
    render(() => jsx(Page, {}), page)
    refetch()
    expect(errors.mock.calls.flat().join(' ')).toContain('a mistake')
    expect(errors).toHaveBeenCalledTimes(1)
    expect(page.textContent).toBe('Bob')
    errors.mockRestore()
  })

  it.each<[string, () => VNodeChild]>([
    ['directly in render()', once],
    ['in a function child', () => p(() => once())],
  ])('made %s asks once', async (_name, view) => {
    render(() => within(view()), page)
    await phases()
    expect(requests.count()).toBe(1)
  })

  it.each<[string, Read, string]>([
    ['the value waits', (u) => u(), '<i>wait</i>'],
    ['`latest` does not', (u) => u.latest, '<p>Guest</p>'],
  ])('with an initialValue, %s', async (_name, read, first) => {
    const Page = () => p(read(createResource(() => ask('Ann'), { initialValue: 'Guest' })[0]))
    render(() => jsx(below(Page), {}), page)
    expect(await phases()).toEqual([first, '<p>Ann</p>'])
  })

  it('shows the fallback for its first request in a transition: there is nothing to keep', async () => {
    const [id, setId] = createSignal<number | false>(false)
    const Page = () => p(createResource(id, (n: number) => ask(`v${n}`))[0]())
    render(() => jsx(below(Page), {}), page)
    startTransition(() => setId(1))
    expect(await phases()).toEqual(['<p></p>', '<i>wait</i>', '<p>v1</p>'])
  })

  it('mutate changes the value and not the state', () => {
    const [u, { mutate }] = createResource(
      () => false,
      () => ask('Ann'),
    )
    mutate('Bob')
    expect([u(), u.state]).toEqual(['Bob', 'unresolved'])
  })

  it('throws its error when it is read, but not while another request is running', async () => {
    let offline = true
    const [u, { refetch }] = createResource(async () => {
      if (offline) throw new Error('offline')

      return ask('Ann')
    })
    await later()
    expect(() => u()).toThrow('offline')
    expect(() => u.latest).toThrow('offline')

    offline = false
    refetch()
    expect([u(), u.latest, u.state, u.error?.message]).toEqual([
      undefined,
      undefined,
      'refreshing',
      'offline',
    ])
    await later(15)
    expect([u(), u.error]).toEqual(['Ann', undefined])
  })

  it('gives its value and its state at once', async () => {
    const seen: string[] = []
    const stop = createRoot((dispose) => {
      const [u] = createResource(() => ask('Ann'))
      createRenderEffect(() => void seen.push(`${u()} ${u.state}`))

      return dispose
    })
    await later(15)
    expect(seen).toEqual(['undefined pending', 'Ann ready'])
    stop()
  })

  it('takes no answer after its owner has ended', async () => {
    const [u, stop] = createRoot(
      (dispose) => [createResource(() => ask('Ann'))[0], dispose] as const,
    )
    stop()
    await later(15)
    expect(u()).toBeUndefined()
  })

  it('takes anything with a `then` as a request', async () => {
    const [u] = createResource(
      // oxlint-disable-next-line unicorn/no-thenable
      () => ({ then: (done: (name: string) => void) => done('Ann') }) as Promise<string>,
    )
    expect(u()).toBe('Ann')
  })
})
