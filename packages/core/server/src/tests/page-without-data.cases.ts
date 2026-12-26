/**
 * A page with the server's markup that came without the data of its loaders
 * (its inline script was blocked, or dropped by a proxy). Shared by
 * `@pyreon/server`'s client entry (`page-without-data.test.ts`) and
 * `@pyreon/zero`'s (`zero/src/tests/page-without-data.test.ts`); node identity
 * in real Chromium: `guarded-route-hydration.cases.ts`.
 *
 * The router loads the data before the page hydrates. Until then the markup
 * stays as it is, and no component runs. The wait is over with whatever the
 * first navigation came to.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { type LoaderContext, redirect, type RouteRecord, useLoaderData } from '@pyreon/router'
import { onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

export interface Entry {
  name: string
  start: (options: { routes: RouteRecord[]; layout: ComponentFn; container: HTMLElement }) => () => void
  /** What a client that is stopped before it mounted leaves in the container. */
  stopped: 'nothing' | 'the markup'
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The app's root layout, as `@pyreon/zero` takes it. */
const Shell = (props: { children?: VNodeChild }): VNodeChild => h('main', null, props.children)

const markup = (id: string, text: string): string =>
  `<main><div data-pyreon-router-view><section id="${id}"><input id="q" /><p>${text}</p></section></div></main>`

export function pageWithoutDataSuite({ name: entry, start, stopped }: Entry): void {
  const win = window as unknown as Record<string, unknown>
  let host: HTMLElement
  let stop: (() => void) | undefined
  /** What ran, in order: components and loaders. */
  let ran: string[]
  let mismatches: unknown[]
  let off: () => void

  beforeEach(() => {
    ran = []
    mismatches = []
    off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    host = document.body.appendChild(document.createElement('div'))
    host.id = 'app'
  })

  afterEach(async () => {
    stop?.()
    stop = undefined
    off()
    host.remove()
    await resetScope('test')
    delete win.__PYREON_LOADER_DATA__
    vi.restoreAllMocks()
    window.history.replaceState(null, '', '/')
  })

  const Rows: ComponentFn = () => {
    ran.push('rows')
    const data = useLoaderData<string>()

    return h('section', { id: 'rows' }, h('input', { id: 'q' }), h('p', null, () => data() ?? 'no rows'))
  }
  const page =
    (id: string): ComponentFn =>
    () => {
      ran.push(id)

      return h('section', { id }, h('input', { id: 'q' }), h('p', null, id))
    }

  // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: only the pages under test exist
  const routesWith = (record: Partial<RouteRecord>): RouteRecord[] => [
    { path: '/rows', component: Rows, ...record },
    { path: '/plain', component: page('plain') },
    { path: '/other', component: page('other') },
    { path: '/private', component: page('private'), beforeEnter: () => false },
  ]

  /** Lands on `/rows` as the server sent it: the visitor typed in its input. */
  function land(record: Partial<RouteRecord>) {
    window.history.replaceState(null, '', '/rows')
    host.innerHTML = markup('rows', 'rows')
    const before = host.innerHTML
    const input = host.querySelector('input')!
    input.value = 'typed'
    input.focus()
    stop = start({ routes: routesWith(record), layout: Shell, container: host })

    return {
      input,
      /** The markup is as the server sent it, and no component ran. */
      expectWaiting(): void {
        expect(host.innerHTML).toBe(before)
        expect(host.querySelector('input')).toBe(input)
        expect(document.activeElement).toBe(input)
        expect(ran).toEqual([])
      },
    }
  }
  const shown = (): string[] => [...host.querySelectorAll('section')].map((section) => section.id)

  describe(`${entry}: a page that came without its data`, () => {
    it('the markup stays while the loader runs, and is adopted with what it loaded', async () => {
      const loader = vi.fn(async () => (await wait(60), 'rows'))
      const { input, expectWaiting } = land({ loader })
      await wait(30)
      expect(loader).toHaveBeenCalledTimes(1)
      expectWaiting()
      await vi.waitFor(() => expect(ran).toEqual(['rows']))
      expect(mismatches).toEqual([])
      expect(host.querySelector('input')).toBe(input)
      expect(input.value).toBe('typed')
      expect(document.activeElement).toBe(input)
      await wait(20)
      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('a loader that returns nothing has answered', async () => {
      const loader = vi.fn(async () => {})
      land({ loader })
      await vi.waitFor(() => expect(host.querySelector('p')!.textContent).toBe('no rows'))
      expect(ran).toEqual(['rows'])
      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('a loader that fails: the markup until then, then what the route shows for it', async () => {
      const { expectWaiting } = land({
        loader: async () => {
          await wait(40)
          throw new Error('no rows today')
        },
        errorComponent: () => h('button', { id: 'again', onClick: () => ran.push('clicked') }, 'It did not load'),
      })
      await wait(20)
      expectWaiting()
      await vi.waitFor(() => expect(host.textContent).toBe('It did not load'))
      // The page is alive.
      host.querySelector<HTMLElement>('#again')!.click()
      expect(ran).toEqual(['clicked'])
    })

    it('a loader that fails, on a route without an errorComponent: the page, without data', async () => {
      land({ loader: () => Promise.reject(new Error('no rows today')) })
      await vi.waitFor(() => expect(host.querySelector('p')!.textContent).toBe('no rows'))
      expect(ran).toEqual(['rows'])
    })

    it('a loader that redirects: the markup until then, then the other page alone', async () => {
      const { expectWaiting } = land({
        loader: async () => {
          await wait(40)
          redirect('/other')
        },
      })
      await wait(20)
      expectWaiting()
      await vi.waitFor(() => expect(shown()).toEqual(['other']))
      expect(window.location.pathname).toBe('/other')
      expect(ran).toEqual(['other'])
    })

    it('a loader that redirects to a page whose guard refuses: nothing of either page', async () => {
      land({ loader: () => redirect('/private') })
      await vi.waitFor(() => expect(shown()).toEqual([]))
      await wait(20)
      expect(shown()).toEqual([])
      expect(ran).toEqual([])
    })

    it('another navigation meanwhile: its page, and the loader is told to stop', async () => {
      let signal: AbortSignal | undefined
      const { expectWaiting } = land({
        loader: (ctx: LoaderContext) => {
          signal = ctx.signal

          return new Promise(() => {})
        },
      })
      await wait(20)
      expectWaiting()
      window.history.pushState(null, '', '/other')
      window.dispatchEvent(new PopStateEvent('popstate'))
      await vi.waitFor(() => expect(shown()).toEqual(['other']))
      expect(signal!.aborted).toBe(true)
      expect(ran).toEqual(['other'])
    })

    it('a sign-out meanwhile: the page of the next user, never the markup or the data of the last one', async () => {
      let user = 'Ada'
      const texts: string[] = []
      const observer = new MutationObserver(() => texts.push(host.textContent ?? ''))
      const { input, expectWaiting } = land({
        loader: async () => {
          const rows = `rows of ${user}`
          await wait(40)

          return rows
        },
      })
      observer.observe(host, { childList: true, subtree: true, characterData: true })
      await wait(20)
      expectWaiting()
      const reset = resetScope('user', { tabs: false })
      user = 'Grace'
      await reset
      await vi.waitFor(() => expect(host.querySelector('p')?.textContent).toBe('rows of Grace'))
      await wait(60)
      observer.disconnect()
      expect(host.querySelector('p')!.textContent).toBe('rows of Grace')
      expect(shown()).toEqual(['rows'])
      expect(host.contains(input)).toBe(false)
      expect(texts.join(' ')).not.toContain('Ada')
    })

    it('stopped meanwhile: the loader is told to stop, and nothing is mounted', async () => {
      let signal: AbortSignal | undefined
      land({
        loader: async (ctx: LoaderContext) => {
          signal = ctx.signal
          await wait(40)

          return 'rows'
        },
      })
      await wait(20)
      stop!()
      expect(signal!.aborted).toBe(true)
      await wait(60)
      expect(ran).toEqual([])
      expect(shown()).toEqual(stopped === 'nothing' ? [] : ['rows'])
    })

    it('a loader that never answers: the markup stays', async () => {
      const { expectWaiting } = land({ loader: () => new Promise(() => {}) })
      await wait(120)
      expectWaiting()
    })
  })

  describe(`${entry}: a page that lacks nothing asks for nothing`, () => {
    it.each([
      ['no loader', '/plain', 'plain', undefined],
      ['a loader whose data came along', '/rows', 'rows', { '/rows': 'rows' }],
      ['a loader that returned nothing on the server', '/rows', 'rows', { __pyreonEmpty: ['/rows'] }],
    ])('%s', async (_, url, id, blob) => {
      const loader = vi.fn(async () => 'rows')
      window.history.replaceState(null, '', url)
      host.innerHTML = markup(id, 'rows')
      const input = host.querySelector('input')
      if (blob) win.__PYREON_LOADER_DATA__ = blob
      stop = start({ routes: routesWith({ loader }), layout: Shell, container: host })
      await vi.waitFor(() => expect(ran).toEqual([id]))
      expect(host.querySelector('input')).toBe(input)
      await wait(20)
      expect(loader).not.toHaveBeenCalled()
      expect(ran).toEqual([id])
    })
  })

  describe(`${entry}: the first page without the server's markup`, () => {
    it.each([
      ['its data came along', { '/rows': 'sent' }, 'sent', 0],
      ['its data did not', undefined, 'loaded', 1],
    ])('%s: the page is built once, with its data', async (_, blob, text, runs) => {
      const loader = vi.fn(async () => (await wait(5), 'loaded'))
      window.history.replaceState(null, '', '/rows')
      if (blob) win.__PYREON_LOADER_DATA__ = blob
      stop = start({ routes: routesWith({ loader }), layout: Shell, container: host })
      await vi.waitFor(() => expect(host.querySelector('p')?.textContent).toBe(text))
      await wait(20)
      expect(ran).toEqual(['rows'])
      expect(loader).toHaveBeenCalledTimes(runs)
    })
  })
}
