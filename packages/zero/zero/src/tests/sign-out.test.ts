// @vitest-environment happy-dom
/**
 * What a zero page does when an answer ends the session (`session.destroy()`
 * leaves a mark in a cookie): everything of the user is cleared first, then the
 * redirect is followed, the value returned or the page started. Through the
 * real `startClient`, router and `<Form>`; only the network is a stub. The
 * whole way, server included, runs in Chromium in `e2e/sign-out.spec.ts`.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { registerReset, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import type { ResolvedRoute, Router, RouteRecord } from '@pyreon/router'
import { getActiveRouter, notFound, RouterProvider, setActiveRouter } from '@pyreon/router'
import { renderToString } from '@pyreon/runtime-server'
import { ISLANDS_ONLY_MARKER } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Form, useSubmission } from '../actions'
import { createApp } from '../app'
import { startClient } from '../client'
import { startIslandsOnlyPage } from '../client-marker'
import { _actionStub, _resetActions } from '../internal'
import { isSignedOut } from '../signed-out-mark'
import { signedOutNavigation } from '../signed-out-navigation'

const MARK = 'pyreon_signed_out=1; Path=/'
const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
/** Waits for it: how long a page takes depends on how busy the machine is. */
const until = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 2 })

/** Waits for exactly these entries; a moment later there are still no others. */
const logged = async (...entries: string[]) => {
  await until(() => expect(log).toEqual(entries))
  await tick()
  expect(log).toEqual(entries)
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError'

/** What the server answers, by the path asked for; `mark` sets the cookie as its `Set-Cookie` would. `late`: nothing stops it. */
type Answer = { body: unknown; mark?: boolean; after?: Promise<void>; late?: boolean }

function server(answers: Record<string, Answer>) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const { body, mark, after, late } = Object.entries(answers).find(([part]) => url.includes(part))![1]

      return new Promise<Response>((resolve, reject) => {
        if (!late) init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
        void Promise.resolve(after).then(() => {
          if (mark) document.cookie = MARK
          resolve(Response.json(body, { headers: { 'X-Zero-Action-Answer': '1', ...(mark && { 'X-Zero-Signed-Out': '1' }) } }))
        })
      })
    }),
  )
}

const log: string[] = []
const name = signal('A')
let stop: (() => void) | undefined
let unregister: (() => void) | undefined
const rejections: unknown[] = []
const onRejection = (event: Event) => rejections.push((event as PromiseRejectionEvent).reason)

const page = (text: string, ...children: unknown[]): ComponentFn => () => {
  log.push(`${text} for ${name.peek() || 'nobody'}`)
  return h('main', null, text, ...(children as never[]))
}

function start(routes: RouteRecord[], options: { layout?: ComponentFn } = {}): void {
  document.body.innerHTML = '<div id="app"></div>'
  stop = startClient({ routes, ...options })
}

beforeEach(() => {
  log.length = rejections.length = 0
  name.set('A')
  unregister = registerReset(() => {
    log.push('cleared')
    name.set('')
  })
  window.history.replaceState(null, '', '/')
  window.addEventListener('unhandledrejection', onRejection)
})

afterEach(() => {
  stop?.()
  stop = undefined
  unregister?.()
  window.removeEventListener('unhandledrejection', onRejection)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  _resetActions()
  setActiveRouter(null)
  document.cookie = 'pyreon_signed_out=; Path=/; Max-Age=-1'
  document.head.innerHTML = document.body.innerHTML = ''
  localStorage.clear()
})

describe('an action that ends the session', () => {
  const signOut = _actionStub<{ ok: true }>('sign-out')
  const save = _actionStub('save')
  const submit = () => document.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))

  it('<Form>: clears, then follows the redirect', async () => {
    server({ 'sign-out': { body: { kind: 'redirect', to: '/login' }, mark: true } })
    start([
      { path: '/', component: page('home', h(Form, { action: signOut }, h('button', null, 'Sign out'))) },
      { path: '/login', component: page('login') },
    ])
    await logged('home for A')
    submit()
    await logged('home for A', 'cleared', 'login for nobody')
    expect(location.pathname).toBe('/login')
    expect(isSignedOut()).toBe(false)
  })

  it('<Form> sent twice: the newer one ends with the reset, the redirect of the first is followed', async () => {
    let answerFirst = (): void => {}
    const first = new Promise<void>((resolve) => (answerFirst = resolve))
    const answers: Record<string, Answer> = { 'sign-out': { body: { kind: 'redirect', to: '/login' }, mark: true, after: first } }
    server(answers)
    start([
      { path: '/', component: page('home', h(Form, { action: signOut }, h('button', null, 'Sign out'))) },
      { path: '/login', component: page('login') },
    ])
    await logged('home for A')
    submit()
    answers['sign-out'] = { ...answers['sign-out']!, after: new Promise(() => {}) }
    submit()
    answerFirst()
    await until(() => expect(location.pathname).toBe('/login'))
  })

  it('<Form> without a redirect: its value and onSuccess come after the reset', async () => {
    server({ 'sign-out': { body: { kind: 'data', status: 200, data: { ok: true } }, mark: true } })
    const Home: ComponentFn = () => {
      const { result } = useSubmission(signOut)
      return h('main', null, () => JSON.stringify(result() ?? null), h(Form, { action: signOut, onSuccess: () => log.push('onSuccess') }))
    }
    const loader = async () => void log.push(`loads for ${name.peek() || 'nobody'}`)
    start([{ path: '/', component: Home, loader }])
    await logged('loads for A')
    submit()
    await until(() => expect(document.querySelector('main')!.textContent).toBe('{"ok":true}'))
    await until(() => expect(log).toHaveLength(4))
    await tick()

    // Loaded once for the visitor, not once more by the submission.
    expect(log.toSorted()).toEqual(['cleared', 'loads for A', 'loads for nobody', 'onSuccess'])
    expect(log.indexOf('onSuccess')).toBeGreaterThan(log.indexOf('cleared'))
  })

  it('<Form> without a redirect on a guarded page: the guard sends the visitor away, and its loader does not run again', async () => {
    server({ 'sign-out': { body: { kind: 'data', status: 200 }, mark: true } })
    start([
      {
        path: '/',
        component: page('home', h(Form, { action: signOut })),
        beforeEnter: () => (name.peek() ? true : '/login'),
        loader: async () => void log.push(`loads for ${name.peek() || 'nobody'}`),
      },
      { path: '/login', component: page('login') },
    ])
    await logged('loads for A', 'home for A')
    const revalidate = vi.spyOn(getActiveRouter() as Router, 'revalidate')
    submit()
    await logged('loads for A', 'home for A', 'cleared', 'login for nobody')
    expect(revalidate).not.toHaveBeenCalled()
  })

  it('a direct call: clears, then navigates and rejects with the redirect, unreported', async () => {
    server({ 'sign-out': { body: { kind: 'redirect', to: '/login' }, mark: true } })
    start([
      { path: '/', component: page('home') },
      { path: '/login', component: page('login') },
    ])
    await logged('home for A')
    void signOut()
    await logged('home for A', 'cleared', 'login for nobody')
    expect(rejections).toEqual([])
  })

  it('a direct call with a value returns it after the reset', async () => {
    server({ 'sign-out': { body: { kind: 'data', status: 200, data: { ok: true } }, mark: true } })
    await expect(signOut()).resolves.toEqual({ ok: true })
    expect(log).toEqual(['cleared'])
  })

  it.each([
    ['at once', { after: new Promise<void>(() => {}) }],
    ['also when the answer still arrives', { wait: 30, late: true }],
  ])('everything else in flight ends as aborted, and leaves nothing: %s', async (_, { wait, ...how }: Partial<Answer> & { wait?: number }) => {
    server({
      'sign-out': { body: { kind: 'data', status: 200 }, mark: true },
      save: { body: { kind: 'data', status: 200, data: 'of A' }, ...(wait && { after: tick(wait) }), ...how },
    })
    const sub = useSubmission(save)
    const submitted = sub.submit({ note: 'of A' }, { url: '/save' })
    const called = save({ note: 'of A' })
    void save({ note: 'nobody waits for this one' })
    expect(sub.pending()).toBe(true)
    await signOut()

    await submitted
    await expect(called).rejects.toSatisfy(isAbort)
    await tick(40)
    expect([sub.pending(), sub.input(), sub.result(), sub.error(), sub.status()]).toEqual([false, undefined, undefined, undefined, undefined])
    expect(rejections).toEqual([])
  })

  it('an answer that comes in just before does not take itself for the one that ended the session', async () => {
    let answerSignOut = (): void => {}
    let answerSave = (): void => {}
    server({
      'sign-out': { body: { kind: 'redirect', to: '/login' }, mark: true, after: new Promise((r) => (answerSignOut = r)) },
      save: { body: { kind: 'data', status: 200, data: 'of A' }, after: new Promise((r) => (answerSave = r)) },
    })
    start([
      { path: '/', component: page('home') },
      { path: '/login', component: page('login') },
    ])
    await logged('home for A')
    const sub = useSubmission(save)
    const submitted = sub.submit({}, { url: '/save' })
    void signOut()
    document.cookie = MARK // The browser stores it before the page gets the answer.
    answerSave()
    await submitted
    expect(log).toEqual(['home for A'])
    answerSignOut()
    await logged('home for A', 'cleared', 'login for nobody')
    expect(location.pathname).toBe('/login')
    expect(sub.result()).toBeUndefined()
  })

  it('a settled result is cleared too', async () => {
    server({ save: { body: { kind: 'data', status: 200, data: 'of A' } }, 'sign-out': { body: { kind: 'data', status: 200 }, mark: true } })
    const sub = useSubmission(save)
    await sub.submit({}, { url: '/save' })
    expect(sub.result()).toBe('of A')
    await signOut()
    expect(sub.result()).toBeUndefined()
  })

  it('when a reset fails and there is no redirect, the page is loaded again: it is empty', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
    const broken = registerReset(() => {
      throw new Error('broken')
    })
    server({ 'sign-out': { body: { kind: 'data', status: 200, data: { ok: true } }, mark: true } })
    await signOut()
    broken()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('when a reset fails, the redirect loads a document', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = registerReset(() => {
      throw new Error('broken')
    })
    const assign = vi.fn()
    server({ 'sign-out': { body: { kind: 'redirect', to: '/login' }, mark: true } })
    vi.stubGlobal('location', { href: 'http://localhost/', pathname: '/', assign })
    setActiveRouter({ push: vi.fn(), _base: '' } as never)
    void signOut()
    await until(() => expect(assign).toHaveBeenCalledWith('/login'))
    broken()
    expect(error.mock.calls.map(([text]) => text)).toContainEqual(expect.stringContaining('[Pyreon] The session ended'))
  })
})

describe('a page that loads after a sign-out', () => {
  const routes: RouteRecord[] = [{ path: '/', component: page('home') }]

  it('clears what the user left before the app starts, and keeps what the server wrote into this page', async () => {
    document.cookie = MARK
    const stamp = localStorage.getItem('pyreon:reset')
    const w = window as unknown as Record<string, unknown>
    w.__PYREON_LOADER_DATA__ = { '/': 'of nobody' }
    start(routes)
    expect(log).toEqual([])
    await logged('cleared', 'home for nobody')
    expect(w.__PYREON_LOADER_DATA__).toEqual({ '/': 'of nobody' })
    expect(isSignedOut()).toBe(false)
    expect(localStorage.getItem('pyreon:reset')).not.toBe(stamp)
    delete w.__PYREON_LOADER_DATA__
  })

  it('a cleanup before that cancels the start', async () => {
    document.cookie = MARK
    start(routes)
    stop!()
    await tick(20)
    expect(log).toEqual(['cleared'])
  })

  it('a mark this page cannot delete (another path) is acted on once, and the next sign-out again', async () => {
    window.history.replaceState(null, '', '/shop/cart')
    const shop = [{ path: '/shop/cart', component: page('cart') }]
    document.cookie = 'pyreon_signed_out=first; Path=/shop'
    start(shop)
    await logged('cleared', 'cart for nobody')
    expect(document.cookie).toContain('pyreon_signed_out=first')

    for (const wanted of [[], ['cleared']]) {
      stop!()
      setActiveRouter(null)
      log.length = 0
      name.set('B')
      if (wanted.length > 0) document.cookie = 'pyreon_signed_out=second; Path=/'
      start(shop)
      await logged(...wanted, `cart for ${wanted.length > 0 ? 'nobody' : 'B'}`)
    }

    // A sign-out on a page that does not see it changes nothing about it.
    for (const [path, routes, wanted] of [
      ['/', [{ path: '/', component: page('home') }], ['cleared', 'home for nobody']],
      ['/shop/cart', shop, ['cart for nobody']],
    ] as const) {
      stop!()
      setActiveRouter(null)
      log.length = 0
      window.history.replaceState(null, '', path)
      if (path === '/') document.cookie = MARK
      start([...routes])
      await logged(...wanted)
    }
    // Nor does one that this page cannot delete either: both stay written down.
    const { isSignedOut, removeMark } = await import('../signed-out-mark')
    document.cookie = 'pyreon_signed_out=; Path=/; Max-Age=-1'
    window.history.replaceState(null, '', '/account')
    document.cookie = 'pyreon_signed_out=third; Path=/account'
    expect(isSignedOut()).toBe(true)
    removeMark()
    for (const path of ['/account', '/shop/cart']) {
      window.history.replaceState(null, '', path)
      expect(isSignedOut()).toBe(false)
    }
    // As many as a site has paths, but not without end.
    for (let i = 0; i < 30; i++) {
      document.cookie = `pyreon_signed_out=${i}; Path=/shop`
      removeMark()
    }
    expect(localStorage.getItem('pyreon:signed-out')?.split(' ')).toHaveLength(20)
    expect(isSignedOut()).toBe(false)
    document.cookie = 'pyreon_signed_out=; Path=/account; Max-Age=-1'
    document.cookie = 'pyreon_signed_out=; Path=/shop; Max-Age=-1'
  })

  it('acts on the mark of a Secure session, `__Host-`, and deletes it', async () => {
    const { happyDOM } = window as unknown as { happyDOM: { setURL(url: string): void } }
    const before = location.href
    happyDOM.setURL('https://shop.example/')
    document.cookie = '__Host-pyreon_signed_out=1; Path=/; Secure'
    expect(isSignedOut()).toBe(true)
    start(routes)
    try {
      await logged('cleared', 'home for nobody')
      expect(document.cookie).toBe('')
    } finally {
      happyDOM.setURL(before)
    }
  })

  it('the mark goes in the step that clears: a tab that closes before it leaves the mark for the next page', async () => {
    document.cookie = MARK
    const seen: boolean[] = []
    const off = registerReset(async () => {
      await tick(10)
      seen.push(isSignedOut())
    })
    start(routes)
    expect([isSignedOut(), seen]).toEqual([true, []])
    await until(() => expect(isSignedOut()).toBe(false))
    await until(() => expect(seen).toEqual([false]))
    off()
  })

  it('an islands-only page clears before its islands start', async () => {
    document.cookie = MARK
    document.head.innerHTML = ISLANDS_ONLY_MARKER
    document.body.innerHTML = '<pyreon-island data-component="Name" data-props="{}" data-hydrate="load"></pyreon-island>'
    stop = startIslandsOnlyPage({
      islands: { __pyreonIslandRegistry: { Name: async () => ({ default: page('island') }) }, __pyreonIslandsEnabled: true },
    })
    await vi.waitFor(() => expect(log).toEqual(['cleared', 'island for nobody']))
  })

  it('starts also when something could not be cleared', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = registerReset(() => {
      throw new Error('broken')
    })
    document.cookie = MARK
    start([{ path: '/', component: page('home') }])
    await logged('cleared', 'home for nobody')
    await until(() => expect(document.body.textContent).toBe('home'))
    broken()
    expect(error.mock.calls.map(([text]) => text)).toContainEqual(expect.stringContaining('[Pyreon] The session ended'))
  })

  it('without the mark nothing is cleared', async () => {
    start(routes)
    await logged('home for A')
  })
})

describe('a sign-out in another tab', () => {
  const ISLANDS_PAGE = '<main>of A</main>'
  /** As on a page that has not loaded the sign-out: then the tab hears of it. */
  const signOutElsewhere = (): ReturnType<typeof vi.spyOn> => {
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
    localStorage.setItem('pyreon:reset', 'by another tab')
    window.dispatchEvent(new StorageEvent('storage', { key: 'pyreon:reset' }))
    document.documentElement.removeAttribute('style')

    return reload
  }
  let listeners: [string, EventListener][] = []
  beforeEach(() => {
    const state = _resetState()
    state.follows = false
    state.stamp = undefined
    listeners = []
    const add = window.addEventListener.bind(window)
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: unknown) => {
      listeners.push([type, fn as EventListener])
      add(type, fn as EventListener)
    })
  })
  afterEach(() => {
    for (const [type, fn] of listeners) window.removeEventListener(type, fn)
    _resetState().stamp = undefined
  })

  it('reaches an app page, and an islands-only page with no islands', async () => {
    start([{ path: '/', component: page('home') }])
    expect(signOutElsewhere()).toHaveBeenCalledOnce()

    stop!()
    localStorage.clear()
    _resetState().follows = false
    _resetState().stamp = undefined
    document.head.innerHTML = ISLANDS_ONLY_MARKER
    document.body.innerHTML = ISLANDS_PAGE
    stop = startIslandsOnlyPage({})
    await vi.waitFor(() => expect(_resetState().follows).toBe(true))
    expect(signOutElsewhere()).toHaveBeenCalled()
  })

  /** Both flags, as the build of such an app sets them. Then nothing here asks whether another tab signed out. */
  const withoutUsers = (): void => {
    vi.stubGlobal('__ZERO_USERS__', false)
    vi.stubGlobal('__PYREON_USERS__', false)
  }

  it('an app that signs nobody out does not listen', async () => {
    withoutUsers()
    start([{ path: '/', component: page('home') }])
    stop!()
    document.head.innerHTML = ISLANDS_ONLY_MARKER
    document.body.innerHTML = ISLANDS_PAGE
    stop = startIslandsOnlyPage({})
    await tick(20)
    expect(_resetState().follows).toBe(false)
    expect(signOutElsewhere()).not.toHaveBeenCalled()
  })

  it('its forms and actions work, and keep nothing for a reset', async () => {
    const holders = async (): Promise<number> => {
      vi.resetModules()
      const before = _resetState().length
      const { useSubmission: use } = await import('../form')
      const after = _resetState().length
      const { _actionStub: stub } = await import('../internal')
      server({ save: { body: { kind: 'data', status: 200, data: 'saved' } } })
      const save = stub('save')
      await expect(save()).resolves.toBe('saved')
      const sub = use(save)
      await sub.submit({}, { url: '/save' })
      expect(sub.result()).toBe('saved')

      return after - before
    }
    const withUsers = await holders()
    withoutUsers()
    expect(await holders()).toBe(withUsers - 1)
    vi.resetModules()
  })

  it('the shell has the same server markup whether or not the build knows of users', async () => {
    const layout = ((props: { children?: unknown }) => h('div', { id: 'shell' }, props.children as never)) as ComponentFn
    const render = async (): Promise<string> => {
      const { App, router } = createApp({ routes: [{ path: '/', component: page('home') }], layout, url: '/' })

      return renderToString(h(RouterProvider, { router }, h(App, null)))
    }
    const html = await render()
    expect(html).toContain('id="shell"')
    withoutUsers()
    expect(await render()).toBe(html)
  })
})

describe('a navigation after a sign-out zero did not send itself', () => {
  // `false`: the build found no loader, and left out what loads data.
  it.each([undefined, false])('is watched for by the started app (loaders in the build: %s)', async (loaders) => {
    vi.stubGlobal('__PYREON_ROUTER_LOADERS__', loaders)
    start([
      { path: '/', component: page('home') },
      { path: '/login', component: page('login') },
    ])
    await logged('home for A')
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
    document.cookie = MARK
    await getActiveRouter()!.push('/login')

    expect(assign).toHaveBeenCalledWith('/login')
    expect(log).toEqual(['home for A'])
  })

  it.each<[step: string, record: Partial<RouteRecord>]>([
    ['the `middleware` of the route', { middleware: () => void (document.cookie = MARK) }],
    ['its `beforeEnter`', { beforeEnter: () => void (document.cookie = MARK) }],
    [
      'its `beforeEnter`, which finds nothing,',
      {
        beforeEnter: () => {
          document.cookie = MARK
          notFound()
        },
      },
    ],
  ])('loads the document when %s ended the session', async (_step, record) => {
    const loader = vi.fn(async () => 1)
    start([
      { path: '/', component: page('home'), notFoundComponent: page('not found') },
      { path: '/account', component: page('account'), loader, ...record },
    ])
    await logged('home for A')
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
    await getActiveRouter()!.push('/account')

    expect(assign.mock.calls).toEqual([['/account']])
    expect(loader).not.toHaveBeenCalled()
    expect(log).toEqual(['home for A'])
  })

  const to = { path: '/login', query: { next: '/a b' }, hash: 'form', meta: {} } as unknown as ResolvedRoute

  it('loads the page as a document', () => {
    const loads: string[] = []
    const guard = signedOutNavigation('/app', (href) => loads.push(href))
    expect(guard(to)).toBeUndefined()
    document.cookie = MARK
    expect(guard(to)).toBe(false)
    expect(loads).toEqual(['/app/login?next=%2Fa%20b'])
  })

  it('gives up on a mark that was still there when the page started (no localStorage to write it down)', () => {
    document.cookie = MARK
    expect(signedOutNavigation('', () => {})(to)).toBeUndefined()
  })
})

it("the app's own layout leaves with the page and is built again for the next user", async () => {
  server({ 'sign-out': { body: { kind: 'redirect', to: '/login' }, mark: true } })
  const signOut = _actionStub('sign-out')
  const Shell: ComponentFn = (props) => {
    const user = name.peek()
    return h('div', null, h('header', null, user || 'Sign in'), props.children as never)
  }
  start([{ path: '/', component: page('home') }, { path: '/login', component: page('login') }], { layout: Shell })
  const shows = (text: string) => until(() => expect(document.querySelector('header')?.textContent).toBe(text))
  await shows('A')
  void signOut()
  await shows('Sign in')
})
