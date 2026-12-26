/**
 * @vitest-environment happy-dom
 *
 * A `hydrate: 'never'` island and an island that hydrates, one inside the
 * other.
 *
 * `never` inside a hydrating one: the outer island runs in the browser and
 * renders the inner marker there, from its own props, so the marker the
 * browser renders must match the one the server wrote. Neither carries
 * `data-props`, and hydration keeps the server's element with its content.
 *
 * A hydrating one inside `never`: the browser never runs it, whichever way the
 * page starts, so nothing reads its props and the server leaves them out too.
 *
 * The server half runs in a separate module graph where `isClient` is false,
 * the same switch `island.ts` reads (as in `island-in-hydrated-page.test.ts`).
 */
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'

type CoreH = typeof import('@pyreon/core').h
type Island = typeof import('../island').island

const row = { name: 'Ada', note: 'only-the-server-shows-this' }

type RowProps = Props & { row: typeof row }

/** Renders `page` in a module graph where the code runs as on a server. */
async function onServer(mode: 'string' | 'stream', page: (h: CoreH, island: Island) => VNodeChild): Promise<string> {
  vi.resetModules()
  vi.doMock('@pyreon/reactivity', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@pyreon/reactivity')>()),
    isClient: false,
  }))
  try {
    // In production a process holds one renderer, and each case loads it anew.
    allowSecondCopyOfRegistered({ rebind: true })
    const { h } = await import('@pyreon/core')
    const { island } = await import('../island')
    const { renderToStream, renderToString } = await import('@pyreon/runtime-server')
    const root = h('main', null, page(h, island))
    if (mode === 'string') return await renderToString(root)

    return await new Response(renderToStream(root)).text()
  } finally {
    vi.doUnmock('@pyreon/reactivity')
    vi.resetModules()
  }
}

/** Puts server HTML into the document. */
function show(html: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.appendChild(host)

  return host
}

const settle = () => new Promise((done) => setTimeout(done, 20))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe("a 'never' island inside an island that hydrates", { timeout: 30_000 }, () => {
  /** `Outer` hydrates; it shows a button and, inside it, a `never` island given a whole row. */
  function outer(h: CoreH, island: Island, onClick: () => void): VNodeChild {
    const Badge = island<RowProps>(async () => ({ default: (props) => h('i', null, props.row.name) }), {
      name: 'Badge',
      hydrate: 'never',
    })
    const Outer: ComponentFn = () =>
      h('section', null, h('button', { type: 'button', onClick }, 'go'), h(Badge, { row }), h('p', null, 'after'))

    return h(island(async () => ({ default: Outer }), { name: 'Outer', hydrate: 'load' }), null)
  }

  for (const env of ['development', 'production'] as const) {
    for (const mode of ['string', 'stream'] as const) {
      it(`${env}, ${mode} mode: hydration keeps the server's inner island as it is`, async () => {
        vi.stubEnv('NODE_ENV', env)
        const html = await onServer(mode, (h, island) => outer(h, island, () => {}))
        expect(html).not.toContain(row.note)

        const host = show(html)
        const inner = host.querySelector('pyreon-island[data-component="Badge"]')!
        const before = inner.outerHTML
        expect(before).toContain('<i>Ada</i>')
        expect(inner.hasAttribute('data-props')).toBe(false)

        const { h } = await import('@pyreon/core')
        const { hydrateRoot, onHydrationMismatch } = await import('@pyreon/runtime-dom')
        const { island } = await import('../island')
        const click = vi.fn()
        const mismatches: unknown[] = []
        const stop = onHydrationMismatch((c) => mismatches.push(c))
        const dispose = hydrateRoot(host, h('main', null, outer(h, island, click)))
        const outerEl = host.querySelector('pyreon-island[data-component="Outer"]')!
        await vi.waitFor(() => expect(outerEl.hasAttribute('data-island-hydrated')).toBe(true), { timeout: 10_000 })

        host.querySelector('button')!.click()
        expect(click).toHaveBeenCalledTimes(1)
        expect(mismatches).toEqual([])
        expect(host.querySelector('pyreon-island[data-component="Badge"]')).toBe(inner)
        expect(inner.outerHTML).toBe(before)

        stop()
        dispose()
      })
    }
  }
})

describe("an island that hydrates inside a 'never' island", { timeout: 30_000 }, () => {
  /** A `never` island whose content holds a `load` island given a whole row; `loaded` hears of the inner loader. */
  function frame(h: CoreH, island: Island, loaded: () => void): VNodeChild {
    const Inner = island<RowProps>(
      async () => {
        loaded()

        return { default: (props) => h('i', null, props.row.name) }
      },
      { name: 'Inner', hydrate: 'load' },
    )
    const Frame: ComponentFn = () => h('section', null, h(Inner, { row }))

    return h(island(async () => ({ default: Frame }), { name: 'Frame', hydrate: 'never' }), null)
  }

  for (const mode of ['string', 'stream'] as const) {
    it(`${mode} mode: \`hydrateIslands\` never loads it, and the page does not hold its props`, async () => {
      const html = await onServer(mode, (h, island) => frame(h, island, () => {}))
      expect(html).toContain('<i>Ada</i>')
      expect(html).not.toContain(row.note)

      const inner = show(html).querySelector('pyreon-island[data-component="Inner"]')!
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const load = vi.fn(async () => ({ default: () => null }))
      const { hydrateIslands } = await import('../client')
      const stop = hydrateIslands({ Inner: load })
      await settle()

      expect(load).not.toHaveBeenCalled()
      expect(inner.innerHTML).toContain('<i>Ada</i>')
      // It reports the nesting and stops there: it never gets as far as the props.
      expect(inner.getAttribute('data-island-error')).toBe('nested')
      expect(error).toHaveBeenCalledTimes(1)
      stop()
    })

    it(`${mode} mode: a page the app hydrates never loads it either`, async () => {
      const host = show(await onServer(mode, (h, island) => frame(h, island, () => {})))
      const before = host.innerHTML

      const { h } = await import('@pyreon/core')
      const { hydrateRoot, onHydrationMismatch } = await import('@pyreon/runtime-dom')
      const { island } = await import('../island')
      const loaded = vi.fn()
      const mismatches: unknown[] = []
      const stop = onHydrationMismatch((c) => mismatches.push(c))
      const dispose = hydrateRoot(host, h('main', null, frame(h, island, loaded)))
      await settle()

      expect(loaded).not.toHaveBeenCalled()
      expect(mismatches).toEqual([])
      expect(host.innerHTML).toBe(before)
      stop()
      dispose()
    })
  }
})
