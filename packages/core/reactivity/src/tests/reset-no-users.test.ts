// @vitest-environment happy-dom
/**
 * `globalThis.__PYREON_USERS__ === false`: the build of an app that signs
 * nobody out (`users-flag.ts` in @pyreon/vite-plugin). In a real build it is a
 * `define`, folded where it is read; here the global is set. Whether the code
 * leaves the bundle is in `reset-treeshake.test.ts` of `@pyreon/test-utils`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effect, registerReset, resetScope, setErrorHandler, signal } from '../index'
import { _b, type LazyNotify } from '../batch'
import { _claimUserData, _forUser, _held, _holds, _holdsInstance, _holdsUntil, _NO_USERS, _resetState, type WithUsers } from '../internal'

const NO_USERS = expect.stringMatching(/^\[Pyreon\] resetScope\(\) was not found in the app .*Set `users: true` in the options of zero\(\)/) as string

const flag = globalThis as { -readonly [key in keyof WithUsers]: WithUsers[key] }

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  history.replaceState(null, '')
  Object.assign(_resetState(), { own: undefined, follows: undefined, users: undefined, stamp: undefined, startedOver: undefined, leaves: undefined, joins: undefined, [_NO_USERS]: undefined })
})

afterEach(() => {
  delete flag.__PYREON_USERS__
  delete (performance as { timeOrigin?: number }).timeOrigin
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

/** Registers one of each kind, and says how many the registry has got. */
function register(): number {
  const before = _resetState().length
  _holds(() => {})
  _held(new Map())
  _holdsInstance({}, () => {})
  const release = _holdsUntil(() => {})
  const added = _resetState().length - before + (_resetState().own?.length ?? 0)
  _resetState().length = before
  release()

  return added
}

/** Puts hooks of its own into the core, lets an effect and a computed throw, and ends an effect and a listener. */
function askedHooks(): { asked: string[]; told: string[]; eager: boolean } {
  const asked: string[] = []
  const told: string[] = []
  const { h, t, w } = _b
  _b.h = () => (asked.push('an error'), true)
  _b.t = () => (asked.push('a computed that threw'), false)
  _b.w = () => void asked.push('a run')
  setErrorHandler((err) => void told.push((err as Error).message))
  try {
    const n = signal(0)
    const broken = effect(() => {
      if (n() > 0) throw new Error('effect')
    })
    n.set(1)
    broken.dispose()
    n.subscribe(() => {})()
    const half = computed(() => {
      throw new Error('computed')
    })
    half()
    const source = signal(0)
    const same = computed(() => source(), { equals: Object.is })
    same()

    return { asked, told, eager: (source as unknown as { _s1: LazyNotify })._s1._e !== undefined }
  } finally {
    Object.assign(_b, { h, t, w })
    setErrorHandler(undefined as never)
  }
}

describe('a build without users', () => {
  /** The document of such a build that loads `resetScope`, with what the one before left in the browser. */
  async function loaded(): Promise<typeof import('../reset')> {
    vi.resetModules()
    _resetState().follows = undefined
    _resetState().stamp = undefined
    _resetState().startedOver = undefined
    unhide()
    // It was asked for after the sign-out.
    Object.defineProperty(performance, 'timeOrigin', { configurable: true, value: Date.now() + 1 })
    flag.__PYREON_USERS__ = false

    return import('../reset')
  }
  /** The page that is to leave is hidden until the next one is there. */
  const isHidden = (): boolean => document.documentElement.style.getPropertyValue('content-visibility') === 'hidden' || document.body.style.display === 'none'
  const unhide = (): void => {
    for (const el of [document.documentElement, document.body]) el.removeAttribute('style')
  }
  const store = (value: string): boolean => _claimUserData(localStorage, localStorage, ['key', 'draft'], () => {}, () => localStorage.setItem('draft', value))
  const why = (reset: Promise<void>): Promise<unknown> => reset.then(() => 'it resolved', (err: AggregateError) => err.errors.map((one: Error) => one.message))

  it.each(['production', 'development'])('resetScope clears what it knows, loads the page again and rejects, in %s', async (env) => {
    vi.stubEnv('NODE_ENV', env)
    const load = vi.spyOn(location, 'reload').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const page = await loaded()
    const reset = vi.fn()
    const unregister = page.registerReset(reset)
    expect(store('ada')).toBe(true)
    sessionStorage.setItem('step', 'ada')
    expect(await why(page.resetScope('user'))).toEqual([NO_USERS])
    unregister()
    expect(reset).toHaveBeenCalledOnce()
    expect(localStorage.getItem('draft')).toBeNull()
    expect(load).toHaveBeenCalledOnce()
    expect(isHidden()).toBe(true)
    // The page of the user who left runs until the next one is there.
    expect(store('ada, late')).toBe(false)
    expect(localStorage.getItem('draft')).toBeNull()
    await loaded()
    expect(store('bob')).toBe(true)
  })

  it('hides the page when the browser refuses all that the next one needs to know', async () => {
    const load = vi.spyOn(location, 'reload').mockImplementation(() => {})
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const page = await loaded()
    const refuses = (): never => {
      throw new DOMException('refused', 'SecurityError')
    }
    vi.spyOn(history, 'replaceState').mockImplementation(refuses)
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(refuses)
    expect(await why(page.resetScope('user'))).toEqual([NO_USERS])
    expect([load.mock.calls.length, isHidden()]).toEqual([0, true])
    expect(String(said.mock.calls)).toContain('Reload it.')
  })

  it('every one of its sign-outs loads the page, not the one of a page that was just loaded for that', async () => {
    const load = vi.spyOn(location, 'reload').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect((await loaded()).resetScope('user')).rejects.toThrow('the page is loaded again')
    // The app signs out once more when it starts, because nobody is signed in.
    const again = await loaded()
    const heard = vi.fn()
    const { setErrorHandler: tell } = await import('../index')
    tell(heard)
    await expect(again.resetScope('user')).resolves.toBeUndefined()
    expect(heard.mock.calls.map(([err]) => (err as Error).message)).toEqual([NO_USERS])
    expect(load).toHaveBeenCalledOnce()
    // This page goes on, for whoever signs in now.
    expect(store('bob')).toBe(true)
  })

  it('a page that signs out before it starts has nothing in its memory yet: it goes on', async () => {
    const load = vi.spyOn(location, 'reload').mockImplementation(() => {})
    const page = await loaded()
    expect(store('ada')).toBe(true)
    await expect(page._resetBeforeStart()).resolves.toBeUndefined()
    expect(localStorage.getItem('draft')).toBeNull()
    expect(load).not.toHaveBeenCalled()
    expect(store('bob')).toBe(true)
  })

  it("a sign-out that loads the page itself, and 'test', are told and load nothing", async () => {
    const load = vi.spyOn(location, 'reload').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const page = await loaded()
    expect(await why(page._resetUser())).toEqual([NO_USERS])
    expect(await why(page.resetScope('test'))).toEqual([NO_USERS])
    expect(load).not.toHaveBeenCalled()
  })

  it('follows a sign-out in another tab once it has resetScope or <UserScope>', async () => {
    const load = vi.spyOn(location, 'reload').mockImplementation(() => {})
    await loaded()
    expect(_resetState().follows).toBe(true)
    window.dispatchEvent(new StorageEvent('storage', { key: 'pyreon:reset', newValue: `${Date.now()}.elsewhere` }))
    expect(load).toHaveBeenCalled()
  })

  it('what is there for resetScope only registers nothing', () => {
    flag.__PYREON_USERS__ = false
    expect(register()).toBe(0)
    const state = new Map()
    expect(_held(state)).toBe(state)
  })

  it('a handle of an app without users never stops writing', () => {
    flag.__PYREON_USERS__ = false
    const signedOut = _forUser()
    _resetState().users = 1
    expect(signedOut()).toBe(false)
  })

  it('what resetScope puts into the core is not asked: an error goes to the handler of the app', () => {
    flag.__PYREON_USERS__ = false
    const hooks = askedHooks()
    expect(hooks.told).toEqual(['effect', 'computed'])
    expect(hooks.asked).toEqual([])
    expect(hooks.eager).toBe(false)
  })

  it('what is stored keeps its note: an app on the same origin may sign the user out', () => {
    flag.__PYREON_USERS__ = false
    expect(_claimUserData(localStorage, localStorage, ['key', 'cart'], () => {}, () => localStorage.setItem('cart', '1'))).toBe(true)
    expect(localStorage.getItem('pyreon:user-data:["key","cart"]')).not.toBeNull()
  })
})

it.each([undefined, true])('with %s, as in every other build, everything registers and is cleared', async (value) => {
  if (value !== undefined) flag.__PYREON_USERS__ = value
  const reset = vi.fn()
  const unregister = registerReset(reset)
  await resetScope('user')
  expect(reset).toHaveBeenCalledOnce()
  unregister()
  expect(register()).toBe(4)
  const hooks = askedHooks()
  expect(hooks.told).toEqual([])
  expect(new Set(hooks.asked)).toEqual(new Set(['an error', 'a computed that threw', 'a run']))
  expect(hooks.eager).toBe(true)
})
