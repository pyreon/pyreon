/**
 * @vitest-environment happy-dom
 *
 * An element in a prop of an island that hydrates (`icon={<i>x</i>}`): the
 * server and the browser must turn the same `data-props` into the same thing.
 * The server decodes them in `island()`, the browser in `hydrateIslands` or in
 * `island()` on a page the app hydrates. Three calls of one decoder: if one of
 * them is given another way to read an element, the server shows an element
 * where the browser shows text, or the other way round. So this compares the
 * HTML of a server render with what the browser makes of it.
 *
 * The server half runs in a separate module graph where `isClient` is false,
 * the same switch `island.ts` reads (as in `island-in-hydrated-page.test.ts`).
 */
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'

type Core = typeof import('@pyreon/core')
type Island = typeof import('../island').island

type CardProps = Props & { icon: VNodeChild }

/** What `Card` gets, and what the page must show for it (`null`: whatever it is, both sides show the same). */
const ICONS: Array<[string, icon: (core: Core) => VNodeChild, shown: string | null]> = [
  ['an element', ({ h }) => h('i', { title: 'x' }, 'text', h('b', null, 1)), '<i title="x">text<b>1</b></i>'],
  ['elements in an array', ({ h }) => [h('i', null, 'a'), h('b', null, 'b')], '<i>a</i><b>b</b>'],
  ['a fragment', ({ Fragment, h }) => h(Fragment, null, 'text'), null],
  ['a component element', ({ h }) => h(() => h('b', null, 'an icon'), null), null],
]

const card = (h: Core['h'], island: Island) =>
  island<CardProps>(async () => ({ default: (props) => h('p', null, props.icon) }), { name: 'Card', hydrate: 'load' })

async function serverHtml(mode: 'string' | 'stream', icon: (core: Core) => VNodeChild): Promise<string> {
  vi.resetModules()
  vi.doMock('@pyreon/reactivity', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@pyreon/reactivity')>()),
    isClient: false,
  }))
  try {
    const core = await import('@pyreon/core')
    const { island } = await import('../island')
    const { renderToStream, renderToString } = await import('@pyreon/runtime-server')
    const root = core.h('main', null, core.h(card(core.h, island), { icon: icon(core) }))
    if (mode === 'string') return await renderToString(root)

    return await new Response(renderToStream(root)).text()
  } finally {
    vi.doUnmock('@pyreon/reactivity')
    vi.resetModules()
  }
}

describe.each(['string', 'stream'] as const)('%s: an element in a prop of an island that hydrates', { timeout: 30_000 }, (mode) => {
  beforeEach(() => {
    // The development warnings about elements that do not arrive have their own test (`island-server-props.test.ts`).
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  for (const start of ['hydrateIslands', 'the app'] as const) {
    it.each(ICONS)(`${start}: %s is in the browser what it is in the server's HTML`, async (_name, icon, shown) => {
      const host = document.createElement('div')
      host.innerHTML = await serverHtml(mode, icon)
      document.body.appendChild(host)
      const el = host.querySelector('pyreon-island')!
      const before = el.innerHTML
      if (shown !== null) expect(before).toBe(`<p>${shown}</p>`)
      const content = el.firstElementChild

      const core = await import('@pyreon/core')
      const { island } = await import('../island')
      const { hydrateRoot, onHydrationMismatch } = await import('@pyreon/runtime-dom')
      const mismatches: unknown[] = []
      const unlisten = onHydrationMismatch((c) => mismatches.push(c))
      let stop: () => void
      if (start === 'the app') {
        stop = hydrateRoot(host, core.h('main', null, core.h(card(core.h, island), { icon: icon(core) })))
      } else {
        const { hydrateIslands } = await import('../client')
        const Card: ComponentFn<CardProps> = (props) => core.h('p', null, props.icon)
        stop = hydrateIslands({ Card: async () => ({ default: Card as ComponentFn }) })
      }
      await vi.waitFor(() => expect(el.hasAttribute('data-island-hydrated')).toBe(true), { timeout: 10_000 })

      expect(mismatches).toEqual([])
      expect(el.innerHTML).toBe(before)
      expect(el.firstElementChild).toBe(content)
      unlisten()
      stop()
    })
  }
})
