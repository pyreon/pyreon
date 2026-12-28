/**
 * Real-Chromium locks for a page from the server with a part that still waits
 * for its data in the browser: the visitor scrolls, reads on and goes to
 * another page meanwhile. The browser keeps the server's nodes for the part
 * until it can hydrate them, so they stay in place when the data comes, and
 * they leave with their page when it does not come in time.
 *
 * `renderToString` does not run in the page, so `SERVER` is exactly what it
 * emits for the same `h()` tree (regenerate it if the SSR shape changes).
 */
import { ErrorBoundary, h } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, RouterProvider, RouterView } from '../index'
import { setActiveRouter } from '../router'

// Most of the page's height is the part: without it the page cannot be scrolled this far.
const TALL = 'display:block;height:3000px'
const SCROLLED = 2000
const PART = `<!--$pas--><b style="${TALL}">Ann</b><!--$pae-->`

const SERVER = (part: string) =>
  `<main><div data-pyreon-router-view><article><h1>Home</h1>${part}<p>end</p></article></div></main>`

describe('a page from the server with a part that waits for its data (real Chromium)', () => {
  const name = signal('Ann')
  const click = vi.fn()
  const reported: string[] = []
  let host: HTMLElement
  let answer: () => void
  let fail: (err: Error) => void
  let stop: () => void
  let router: ReturnType<typeof createRouter>

  const Part = async () => {
    await new Promise<void>((resolve, reject) => {
      answer = resolve
      fail = reject
    })

    return h('b', { style: TALL, onClick: click }, () => name())
  }
  const part = h(Part as unknown as ComponentFn, null)
  const text = () => host.textContent

  /** The visitor has scrolled down before the browser hydrates the page. */
  async function open(serverPart: string, view: () => VNodeChild): Promise<Element> {
    const Home: ComponentFn = () => h('article', null, h('h1', null, 'Home'), view(), h('p', null, 'end'))
    const Next: ComponentFn = () => h('article', null, 'Next')
    router = createRouter({
      routes: [
        { path: '/', component: Home },
        { path: '/next', component: Next },
      ],
      mode: 'memory',
      scrollBehavior: 'top',
    })
    await router.isReady()
    host.innerHTML = SERVER(serverPart)
    window.scrollTo(0, SCROLLED)
    expect(window.scrollY).toBe(SCROLLED)
    const fromServer = host.querySelector('b')
    if (!fromServer) throw new Error('the server HTML has no part')
    stop = hydrateRoot(host, h(RouterProvider, { router }, h('main', null, h(RouterView, null))))

    return fromServer
  }

  beforeEach(() => {
    name.set('Ann')
    click.mockClear()
    reported.length = 0
    vi.spyOn(console, 'error').mockImplementation((...args) => void reported.push(args.map(String).join(' ')))
    host = document.createElement('div')
    document.body.append(host)
  })
  afterEach(() => {
    stop()
    router.destroy()
    host.remove()
    setActiveRouter(null)
    window.scrollTo(0, 0)
    vi.restoreAllMocks()
  })

  it('the data comes: the scroll position and the nodes stay, and the part works', async () => {
    const stopReports = onHydrationMismatch((m) => reported.push(m.path))
    const fromServer = await open(PART, () => part)
    expect(window.scrollY).toBe(SCROLLED)
    answer()
    await vi.waitFor(() => {
      name.set('Bob')
      expect(fromServer.textContent).toBe('Bob')
    })
    stopReports()
    expect(window.scrollY).toBe(SCROLLED)
    expect(host.querySelector('b')).toBe(fromServer)
    expect(host.querySelectorAll('b')).toHaveLength(1)
    host.querySelector('b')?.click()
    expect(click).toHaveBeenCalledTimes(1)
  })

  it('the visitor goes on while it waits: only the new page is there, from its top', async () => {
    await open(PART, () => part)
    await router.push('/next')
    expect(text()).toBe('Next')
    await expect.poll(() => window.scrollY).toBe(0)
    // Its answer comes after its page is gone.
    answer()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(text()).toBe('Next')

    await router.push('/')
    answer()
    await expect.poll(text).toBe('HomeAnnend')
    name.set('Bob')
    expect(text()).toBe('HomeBobend')
    stop()
    expect(host.innerHTML).toBe('')
    expect(reported).toEqual([])
  })

  it('its data does not come: the fallback replaces the content of the server', async () => {
    const fallback = (err: unknown) => h('i', null, (err as Error).message)
    await open(`<!--$-->${PART}<!--/$-->`, () => h(ErrorBoundary, { fallback }, part))
    fail(new Error('no data'))
    await expect.poll(text).toBe('Homeno dataend')
  })
})
