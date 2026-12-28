/**
 * `<UserScope>`: what is inside leaves the page while `resetScope('user')`
 * runs and is built again after it, through `h()`, through both shapes the
 * real compiler emits (component children, DOM children as a `_tpl`), and
 * after hydration.
 */
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { h, onMount, onUnmount, UserScope } from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { batch, computed, effect, registerReset, resetScope, type Signal, signal } from '@pyreon/reactivity'
import { _holdsInstance, _NO_USERS, _resetState } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { hydrateRoot, mount } from '../index'

const user = signal('')
let off: (() => void)[] = []

afterEach(() => {
  for (const fn of off) fn()
  off = []
  user.set('')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Compile `source` with the real compiler and return its `App`. */
function compile(source: string, scope: Record<string, unknown>, ssr = false): () => core.VNode {
  const { code } = transformJSX_JS(source, 'user-scope.tsx', { ssr })
  const body = transformSync(code.replace(/^import\s+.*$/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const all: Record<string, unknown> = { ...core, ...reactivity, ...dom, ...scope }
  const names = Object.keys(all).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name))

  return new Function(...names, `${body}\nreturn App`)(...names.map((name) => all[name])) as () => core.VNode
}

/** A header that reads the user at setup, as most do. */
function setupHeader(log: string[]) {
  return () => {
    const name = user.peek()
    onMount(() => {
      log.push(`mounted ${name}`)
    })
    onUnmount(() => log.push(`left ${name}`))

    return h('b', null, name)
  }
}

describe('<UserScope>', () => {
  it('through h(): the children leave before the clearing and are built again after it', async () => {
    const log: string[] = []
    user.set('ada')
    off.push(registerReset(async () => {
      log.push('cleared')
      user.set('')
      await Promise.resolve()
      log.push('async part')
    }))
    const el = document.createElement('div')
    off.push(mount(h('main', null, h(UserScope, null, h(setupHeader(log), null)), h('i', null, 'footer')), el))
    expect(el.textContent).toBe('adafooter')

    const done = resetScope('user')
    expect(el.textContent).toBe('footer')
    await done
    expect(log).toEqual(['mounted ada', 'left ada', 'cleared', 'async part', 'mounted '])
    user.set('bob')
    await resetScope('user')
    expect(el.textContent).toBe('footer')
  })

  it('two calls that overlap (a double click): the page is built again once, for nobody', async () => {
    const log: string[] = []
    const parts: (() => void)[] = []
    user.set('ada')
    off.push(registerReset(() => {
      user.set('')

      return new Promise<void>((resolve) => parts.push(resolve))
    }))
    const el = document.createElement('div')
    off.push(mount(h(UserScope, null, h(setupHeader(log), null)), el))

    const both = [resetScope('user'), resetScope('user')]
    await vi.waitFor(() => expect(parts).toHaveLength(2))
    for (const done of parts) done()
    await Promise.all(both)
    expect(log).toEqual(['mounted ada', 'left ada', 'mounted '])
  })

  it('a second call that has not cleared yet brings the page back, not the first: it would clear under it', async () => {
    let clearings = 0
    const builtAfter: number[] = []
    off.push(registerReset(() => void clearings++))
    off.push(mount(h(UserScope, null, h(() => (builtAfter.push(clearings), null), null)), document.createElement('div')))
    await Promise.all([resetScope('user'), resetScope('user')])
    expect(builtAfter).toEqual([0, 2])
    await resetScope('user')
    expect(builtAfter).toEqual([0, 2, 3])
  })

  it.each(['mounted', 'hydrated'])('%s, by an app that keeps no handle: it leaves too, after a garbage collection', async (how) => {
    user.set('ada')
    const Header = (): core.VNode => h('b', null, user.peek()) // Reads nothing that changes.
    const el = document.createElement('div')
    const App = (): core.VNode => h('main', null, h(UserScope, null, () => h(Header, null)))
    if (how === 'hydrated') el.innerHTML = await renderToString(h(App, null))
    ;(() => void (how === 'hydrated' ? hydrateRoot(el, h(App, null)) : mount(h(App, null), el)))()
    expect(el.textContent).toBe('ada')
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r))
      globalThis.gc!()
    }
    user.set('')
    await resetScope('user')
    expect(el.textContent).toBe('')
    // Nobody can unmount it.
    const state = _resetState()
    off.push(() => void (state.own = state.own!.slice(0, -1)))
  })

  it.each(['while it is built', 'in onMount'])('a part that resets once more %s: the parts after it wait for that one', async (when) => {
    // What a store is: made by the first who asks, dropped by a reset.
    let cart: Signal<number> | undefined
    const useCart = (): Signal<number> => (cart ??= signal(0))
    off.push(registerReset(() => {
      cart = undefined
      user.set('')
    }))
    let second: Promise<void> | undefined
    const Page = () => {
      const check = (): void => {
        if (user.peek() === '') second ??= resetScope('user')
      }
      if (when === 'in onMount') onMount(check)
      else check()

      return h('i', null, 'page')
    }
    const Header = () => {
      const count = useCart()

      return h('b', null, () => `cart ${count()}`)
    }
    user.set('ada')
    const el = document.createElement('div')
    off.push(mount(h('main', null, h(UserScope, null, h(Page, null)), h(UserScope, null, h(Header, null))), el))
    await resetScope('user')
    expect(second).toBeDefined()
    await second
    expect(el.textContent).toBe('pagecart 0')
    useCart().set(2)
    expect(el.textContent).toBe('pagecart 2')
  })

  it.each(['while it is built', 'in onMount', 'in an effect'])('a part that resets %s, every time: after ten in a row it stays, with the parts after it', async (when) => {
    const refused: unknown[] = []
    let built = 0
    const Page = () => {
      const signOut = (): void => void resetScope('user').catch((err: unknown) => refused.push(err))
      built++
      if (when === 'in onMount') onMount(signOut)
      else if (when === 'in an effect') effect(signOut)
      else signOut()

      return h('i', null, 'page')
    }
    const el = document.createElement('div')
    off.push(mount(h('main', null, h(UserScope, null, h(Page, null)), h(UserScope, null, h('b', null, 'header'))), el))
    await vi.waitFor(() => expect(refused).toHaveLength(1))
    expect([built, el.textContent]).toEqual([12, 'pageheader'])
    expect(String(refused[0])).toContain('Call it where the user signs out instead.')
  })

  it('builds nothing once it is unmounted, and lets go', async () => {
    const own = (): readonly unknown[] => _resetState().own ?? []
    const before = own().length
    const setups: string[] = []
    const el = document.createElement('div')
    const unmount = mount(h(UserScope, null, h(setupHeader(setups), null)), el)
    expect(own().length).toBe(before + 1)
    unmount()
    expect(own().length).toBe(before)
    const built = setups.length
    await resetScope('user')
    expect(setups.length).toBe(built)
    expect(el.childNodes.length).toBe(0)
  })

  it('follows a sign-out in another tab, also when nothing on the page has the sign-out code', () => {
    const state = _resetState()
    localStorage.clear()
    state.follows = false // As on a page that never loaded resetScope.
    state.stamp = undefined
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
    // This file loads resetScope, whose own listener would answer too.
    const listen = vi.spyOn(globalThis, 'addEventListener')
    off.push(mount(h(UserScope, null, h('p', null, 'ada')), document.createElement('div')))
    expect(listen.mock.calls.map(([type]) => type)).toEqual(['storage', 'pageshow'])
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }))
    expect(reload).not.toHaveBeenCalled()
    localStorage.setItem('pyreon:reset', 'by another tab')
    window.dispatchEvent(new StorageEvent('storage', { key: 'pyreon:reset' }))
    expect(reload).toHaveBeenCalledOnce()

    reload.mockRestore()
    listen.mockRestore()
    document.documentElement.removeAttribute('style')
    localStorage.clear()
    sessionStorage.clear()
    state.stamp = undefined
  })

  const shapes = {
    'a component': '<Header />',
    'DOM (a template)': '<p class="who">{user()}</p>',
    'several children': '<Header /><p>{user()}</p>{() => user()}',
  }
  for (const [shape, children] of Object.entries(shapes)) {
    it(`through the real compiler, children: ${shape}; built again twice`, async () => {
      const App = compile(`const App = () => <main><UserScope>${children}</UserScope></main>`, {
        user,
        Header: setupHeader([]),
      })
      off.push(registerReset(() => user.set('')))
      user.set('ada')
      const el = document.createElement('div')
      off.push(mount(h(App, null), el))
      expect(el.textContent).toContain('ada')
      for (const next of ['bob', 'eve']) {
        const done = resetScope('user')
        expect(el.querySelector('main')!.textContent).toBe('')
        await done
        expect(el.textContent).toBe('')
        user.set(next)
        // A reactive reader shows the next user; a setup-captured one was built while nobody was signed in.
        expect(el.textContent).toBe(shape === 'a component' ? '' : shape === 'several children' ? next + next : next)
      }
    })
  }

  // Outside a scope the header is told by its signals. `hasUser` is a computed, so it is known after the text was asked to run.
  const headers = {
    'one that asks first': ['<Show when={() => hasUser()}><b>{session().name}</b></Show>', 'ok', ''],
    'one that takes the user for granted': ['<b title={session().name}>{session().name}</b>', '2 errors', 'ada'],
  } as const
  for (const [header, [source, result, text]] of Object.entries(headers)) {
    it.each(['by itself', 'in an event handler'])(`through the real compiler, a header beside the scope, ${header} (called %s)`, async (how) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const session = signal<{ name: string } | null>({ name: 'ada' })
      const App = compile(`const App = () => <main>${source}<UserScope><p>{'the page of ' + session()?.name}</p></UserScope></main>`, {
        session,
        hasUser: computed(() => session() !== null),
      })
      off.push(registerReset(() => session.set(null)))
      const el = document.createElement('div')
      off.push(mount(h(App, null), el))
      expect(el.textContent).toBe('adathe page of ada')
      let done!: Promise<unknown>
      const signOut = (): void => void (done = resetScope('user').then(() => 'ok', (error: AggregateError) => `${error.errors.length} errors`))
      if (how === 'by itself') signOut()
      else batch(signOut)
      expect(el.textContent).toBe('ada')
      expect(await done).toBe(result)
      // After one that failed the page stays empty: the header still shows who was there.
      expect(el.textContent).toBe(text + (result === 'ok' ? 'the page of undefined' : ''))
      vi.restoreAllMocks()
      _resetState().joins = undefined
    })
  }

  describe('through the real compiler, a header beside the scope that takes the user for granted', () => {
    const shows: Record<string, string> = {
      'a text': '<b>{session().name}</b>',
      'an attribute': '<b title={session().name}>x</b>',
      'a computed': '<b>{name()}</b>',
      'a choice': '<b>{session().name ? <i>ada</i> : <i>nobody</i>}</b>',
      'a list': '<b><For each={() => session().tags} by={(tag) => tag}>{(tag) => <i>{tag}</i>}</For></b>',
      'an accessor with a component': '<b>{() => <Name name={session().name} />}</b>',
    }
    function put(source: string) {
      // Where an error goes that nobody takes.
      vi.spyOn(console, 'error').mockImplementation(() => {})
      off.push(() => {
        vi.restoreAllMocks()
        _resetState().joins = undefined
      })
      const session = signal<{ name: string; tags: string[] } | null>({ name: 'ada', tags: ['ada'] })
      const App = compile(`const App = () => <main>${source}<UserScope><Page /></UserScope></main>`, {
        session,
        Page: () => h('p', null, session.peek() ? () => session()!.name : 'nobody'),
        name: computed(() => session()!.name),
        Name: (props: { name: string }) => h('i', null, () => props.name),
      })
      const el = document.createElement('div')
      off.push(mount(h(App, null), el))
      expect(el.querySelector('b')!.outerHTML).toContain(source === shows['an attribute'] ? 'title="ada"' : 'ada')

      return { session, page: () => el.querySelector('p') }
    }
    const failures = (reset: Promise<void>): Promise<number> => reset.then(() => 0, (error: AggregateError) => error.errors.length)

    it.each(Object.keys(shows))('%s: the app sets the user to null and ends the session, then resets: it fails, and the page stays empty', async (what) => {
      const { session, page } = put(shows[what]!)
      session.set(null)
      await new Promise((r) => setTimeout(r, 2))
      expect(await failures(resetScope('user'))).toBe(1)
      expect(page()).toBeNull()
      // Somebody signs in after all: the header is right again, and so is a sign-out that ends with a guest.
      session.set({ name: 'guest', tags: ['guest'] })
      expect(await failures(resetScope('user'))).toBe(0)
      expect(page()!.textContent).toBe('guest')
    })

    it.each(['two events', 'one event handler'])('a double click (%s): both fail, and the page stays empty', async (how) => {
      const { session, page } = put(shows['a text']!)
      off.push(registerReset(() => session.set(null)))
      const both: Promise<number>[] = []
      const click = (): void => void both.push(failures(resetScope('user')))
      if (how === 'two events') {
        click()
        await new Promise((r) => setTimeout(r, 1))
        click()
      } else {
        batch(() => {
          click()
          click()
        })
      }
      expect(await Promise.all(both)).toEqual([1, 1])
      expect(page()).toBeNull()
    })

    it.each(Object.keys(shows).flatMap((what) => ['before the reset', 'in it'].map((when) => [what, when] as const)))(
      '%s inside the scope, the user goes %s: the page that is built never shows the old name',
      async (what, when) => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        off.push(() => void vi.restoreAllMocks())
        const session = signal<{ name: string; tags: string[] } | null>({ name: 'ada', tags: ['ada'] })
        const name = computed(() => session()!.name)
        const source = `const Page = () => { const once = name(); return <div>{once}${shows[what]}</div> }
          const App = () => <main><UserScope><Page /></UserScope></main>`
        const App = compile(source, { session, name, Name: (props: { name: string }) => h('i', null, () => props.name) })
        const el = document.createElement('div')
        off.push(mount(h(App, null), el))
        expect(el.innerHTML).toContain('ada')
        if (when === 'in it') off.push(registerReset(() => session.set(null)))
        else session.set(null)
        await resetScope('user')
        expect(el.querySelector('main')!.childElementCount).toBe(1)
        expect(el.innerHTML).not.toContain('ada')
      },
    )

    it('the same inside the scope is no error of the reset: that part has left', async () => {
      const { session, page } = put('<b>ada</b>')
      session.set(null)
      expect(vi.mocked(console.error).mock.calls).toHaveLength(1)
      expect(page()!.textContent).toBe('ada')
      expect(await failures(resetScope('user'))).toBe(0)
      expect(page()!.textContent).toBe('nobody')
    })
  })

  it.each([[undefined, true], [true, true], [false, false]])('the container holds what is mounted in it, unless the flag of the build says that there are no users (%s)', (users, holds) => {
    vi.stubGlobal('__PYREON_USERS__', users)
    const [fresh, served] = [document.createElement('div'), document.createElement('div')]
    served.innerHTML = '<p>ada</p>'
    const page = (): core.VNode => h('p', null, 'ada')
    const ends = [mount(h(page, null), fresh), hydrateRoot(served, h(page, null))]
    expect(['_unmount' in fresh, '_unmount' in served]).toEqual([holds, holds])
    for (const end of ends) end()
    expect(fresh.innerHTML + served.innerHTML).toBe('')
  })

  it('in a build whose flag says that there are no users: shows its children, and follows the other tabs', async () => {
    vi.stubGlobal('__PYREON_USERS__', false)
    const shell = () => h('main', null, h(UserScope, null, 'ada'))
    expect(await renderToString(h(shell, null))).toContain('ada')
    const state = _resetState()
    const { follows, startedOver, stamp } = state
    state.follows = false
    const listen = vi.spyOn(window, 'addEventListener').mockImplementation(() => {})
    const el = document.createElement('div')
    off.push(mount(h(shell, null), el))
    expect(el.textContent).toBe('ada')
    expect(listen.mock.calls.map(([type]) => type)).toContain('storage')
    Object.assign(state, { follows, startedOver, stamp, [_NO_USERS]: undefined })
  })

  describe('through the real compiler, a text with a method call outside the scope, which has no binding', () => {
    // The compiler has to see that `name` is a signal.
    const source = (app: string): string => `const name = signal('ada')
      const shown = signal(true)
      take(name, shown)
      const Text = () => <b>{name().toUpperCase()}</b>
      const App = () => <main>${app}<UserScope><p>page</p></UserScope></main>`
    type Signals = [name: reactivity.Signal<string | null>, shown: reactivity.Signal<boolean>]

    function put(app: string) {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      off.push(() => {
        vi.restoreAllMocks()
        _resetState().joins = undefined
      })
      let signals!: Signals
      const App = compile(source(app), { take: (...made: Signals) => void (signals = made) })
      const el = document.createElement('div')
      off.push(mount(h(App, null), el))
      expect(el.innerHTML).toContain('ADA')

      return { name: signals[0], shown: signals[1], el }
    }
    const result = (): Promise<string> => resetScope('user').then(() => 'ok', (error: AggregateError) => `${error.errors.length} errors`)

    it('has none', () => {
      expect(transformJSX_JS(source('<Text />'), 'user-scope.tsx').code).toContain('_bindDirect(name')
    })

    it.each(['long before', 'in the reset'])('broken %s: the reset fails, the page stays empty and the text keeps the old name', async (when) => {
      const { name, el } = put('<Text />')
      if (when === 'in the reset') off.push(registerReset(() => name.set(null)))
      else name.set(null)
      expect([await result(), el.textContent]).toEqual(['1 errors', 'ADA'])
    })

    it('broken long before, and repaired by the reset', async () => {
      const { name, el } = put('<Text />')
      name.set(null)
      off.push(registerReset(() => name.set('guest')))
      expect([await result(), el.textContent]).toEqual(['ok', 'GUESTpage'])
    })

    it('broken, and gone from the page since', async () => {
      const { name, shown, el } = put('{() => (shown() ? <Text /> : <i>nobody</i>)}')
      name.set(null)
      shown.set(false)
      expect([await result(), el.textContent]).toEqual(['ok', 'nobodypage'])
    })

    it('inside a scope: it leaves with the page', async () => {
      const { name, el } = put('<UserScope>{() => (name() ? <Text /> : <i>nobody</i>)}</UserScope>')
      name.set(null)
      expect([await result(), el.textContent]).toEqual(['ok', 'nobodypage'])
    })
  })

  it('hydrates the server markup in place, and works after it', async () => {
    const source = 'const App = () => <main><UserScope><Header /><p>{user()}</p></UserScope></main>'
    user.set('ada')
    const html = await renderToString(h(compile(source, { user, Header: setupHeader([]) }, true), null))
    const el = document.createElement('div')
    el.innerHTML = html
    const p = el.querySelector('p')
    expect(p!.textContent).toBe('ada')
    off.push(hydrateRoot(el, h(compile(source, { user, Header: setupHeader([]) }), null)))
    expect(el.querySelector('p')).toBe(p)
    off.push(registerReset(() => user.set('')))
    await resetScope('user')
    expect(el.textContent).toBe('')
    user.set('bob')
    expect(el.querySelector('p')!.textContent).toBe('bob')
  })
})

describe('what a component outside <UserScope> made, and only the page uses', () => {
  /** As a package registers an instance (`createPermissions`): held weakly. */
  const grants = (): Signal<boolean> => {
    const admin = signal(true)
    _holdsInstance(admin, (_kit, own) => own.set(false))

    return admin
  }
  const collect = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r))
      globalThis.gc!()
    }
  }
  const viaH = (): core.VNode => {
    const admin = grants()

    return h('main', null, h('i', null, () => (admin() ? 'admin' : 'guest')))
  }
  const SOURCE = `
    const App = () => {
      const admin = grants()
      return <main><i>{admin() ? 'admin' : 'guest'}</i></main>
    }`
  const show = async (how: string, el: Element): Promise<void> => {
    const [way, shape] = how.split(', ')
    const app = (ssr: boolean): core.VNode => h(shape === 'h()' ? viaH : compile(SOURCE, { grants }, ssr), null)
    if (way === 'mounted') return void mount(app(false), el)
    el.innerHTML = await renderToString(app(true))
    hydrateRoot(el, app(false))
  }

  it.each(['mounted, h()', 'mounted, compiled', 'hydrated, h()', 'hydrated, compiled'])(
    '%s, by an app that keeps no handle: a reset reaches it after a garbage collection',
    async (how) => {
      const el = document.createElement('div')
      await show(how, el)
      expect(el.textContent).toBe('admin')
      await collect()
      await resetScope('user')
      expect(el.textContent).toBe('guest')
    },
  )

  it('the container lets go when it is unmounted, but not of what was mounted there since', async () => {
    const el = document.createElement('div')
    const made: WeakRef<object>[] = []
    const App = (): core.VNode => {
      const admin = grants()
      made.push(new WeakRef(admin))

      return h('i', null, () => (admin() ? 'admin' : 'guest'))
    }
    const first = (() => mount(h(App, null), el))()
    ;(() => void mount(h(App, null), el))()
    first()
    await collect()
    await resetScope('user')
    expect(el.textContent).toBe('guest')
    ;(() => mount(h(App, null), el)())()
    await collect()
    expect(made.slice(1).map((ref) => ref.deref())).toEqual([undefined, undefined])
  })
})
