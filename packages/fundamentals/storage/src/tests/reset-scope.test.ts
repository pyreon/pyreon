/** `resetScope()` and what is stored in the browser: the user's values go, from any page; `perUser: false` stays. */
import { effectScope, resetScope } from '@pyreon/reactivity'
import { _holdsUntil } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStorage, useCookie, useMemoryStorage, useSessionStorage, useStorage } from '../index'
import { _resetRegistry, _resetStorageListener } from '../internal'
import { signedOutElsewhereDuring } from './fixtures/other-tab'

/** A page load: what is in memory is gone, what is on disk stays. */
const nextPage = (): void => {
  _resetRegistry()
  _resetStorageListener()
}

const wipe = (): void => {
  localStorage.clear()
  sessionStorage.clear()
  for (const pair of document.cookie.split('; ')) document.cookie = `${pair.split('=')[0]}=; Max-Age=-1; Path=/`
  nextPage()
}

beforeEach(wipe)
afterEach(wipe)

/** The notes that name `key`, in either web storage. */
const notes = (key: string): string[] =>
  Object.keys({ ...localStorage, ...sessionStorage }).filter((name) => name.startsWith('pyreon:user-data:') && name.includes(key))

/** What `setup` makes in a page that `resetScope()` takes off before it clears anything; `leaves` is its unmount hook. */
function pageWith<T>(setup: () => T, leaves: (made: T) => void = () => {}): T {
  const page = effectScope()
  const made = page.runInScope(setup)
  const gone = _holdsUntil(() => {
    leaves(made)
    page.dispose()
    gone()
  }, 'page')

  return made
}

const custom = new Map<string, string>()

const useCustom = createStorage(
  { get: (key) => custom.get(key) ?? null, set: (key, value) => void custom.set(key, value), remove: (key) => void custom.delete(key) },
  'reset-test',
)

const hooks = { useStorage, useSessionStorage, useCookie, useMemoryStorage, useCustom }

for (const [name, hook] of Object.entries(hooks)) {
  describe(`${name} and resetScope()`, () => {
    it('forgets the value of the user, in memory and where it is stored', async () => {
      const cart = hook('cart', '')
      cart.set('of Ada')
      await resetScope('user')
      expect(cart()).toBe('')
      nextPage()
      expect(hook('cart', '')()).toBe('')
      expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, [...custom]])).not.toContain('Ada')
    })

    it('one made in a component ends with its user: a late write goes nowhere, and the next call makes a new one', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const component = effectScope()
      const cart = component.runInScope(() => hook('cart', ''))
      cart.set('of Ada')
      await resetScope('user')
      cart.set('of Ada, late')
      cart.update((v) => `${v}!`)
      expect(cart()).toBe('')
      const next = effectScope()
      const bobs = next.runInScope(() => hook('cart', ''))
      expect(bobs()).toBe('')
      bobs.set('of Bob')
      expect(bobs()).toBe('of Bob')
      cart.set('of Ada, later')
      cart.remove()
      expect(bobs()).toBe('of Bob')
      expect(warn).toHaveBeenCalledTimes(4)
      warn.mockRestore()
      component.dispose()
      next.dispose()
      if (name === 'useMemoryStorage') return
      nextPage()
      expect(hook('cart', '')()).toBe('of Bob')
    })

    it('one made at module level goes on for the next user', async () => {
      const cart = hook('cart', '')
      cart.set('of Ada')
      await resetScope('user')
      cart.set('of Bob')
      expect(cart()).toBe('of Bob')
      // And everybody who asks for the key gets it: two signals for one key would drift apart.
      expect(hook('cart', '')).toBe(cart)
      if (name === 'useMemoryStorage') return
      nextPage()
      expect(hook('cart', '')()).toBe('of Bob')
    })

    it("keeps perUser: false at a sign-out, and resetScope('test') clears it", async () => {
      const component = effectScope()
      const theme = component.runInScope(() => hook('theme', 'light', { perUser: false }))
      theme.set('grey')
      await resetScope('user')
      expect(theme()).toBe('grey')
      theme.set('dark')
      expect(theme()).toBe('dark')
      if (name !== 'useMemoryStorage') {
        nextPage()
        expect(hook('theme', 'light', { perUser: false })()).toBe('dark')
      }
      const again = hook('theme', 'light', { perUser: false })
      await resetScope('test')
      expect(again()).toBe('light')
      nextPage()
      expect(hook('theme', 'light', { perUser: false })()).toBe('light')
    })

    it('does not read what an earlier user stored and no page used since', async () => {
      if (name === 'useMemoryStorage') return
      hook('draft', '').set('of Ada')
      nextPage()
      await resetScope('user')
      expect(hook('draft', '')()).toBe('')
      expect(custom.has('draft')).toBe(false)
      await Promise.resolve()
      expect(notes('draft')).toEqual([])
    })
  })
}

describe('memory storage nobody uses at the sign-out', () => {
  it('is gone, except perUser: false', async () => {
    const scope = effectScope()
    scope.runInScope(() => {
      useMemoryStorage('step', 0).set(3)
      useMemoryStorage('zoom', 1, { perUser: false }).set(2)
    })
    scope.dispose()
    await resetScope('user')
    expect(useMemoryStorage('step', 0)()).toBe(0)
    expect(useMemoryStorage('zoom', 1, { perUser: false })()).toBe(2)
  })
})

it('the owner line of the guide: the same user keeps their data, another one and an unknown one start with nothing', async () => {
  const signedIn = async (userId: string) => {
    if (useStorage('owner', '')() !== userId) await resetScope('user')
    useStorage('owner', '').set(userId)
  }
  useStorage('cart', '').set('of nobody knows whom')
  nextPage()
  await signedIn('ada')
  expect(useStorage('cart', '')()).toBe('')
  useStorage('cart', '').set('of Ada')
  nextPage() // The session ran out; she signs in again.
  await signedIn('ada')
  expect(useStorage('cart', '')()).toBe('of Ada')
  nextPage()
  await signedIn('bob')
  expect(useStorage('cart', '')()).toBe('')
  expect(localStorage.getItem('owner')).toBe('"bob"')
})

describe('writes on their way', () => {
  it('a debounced cart kept at module level: the last user\'s write never lands, the next one\'s does', async () => {
    const cart = useStorage('cart', '', { writeDebounceMs: 5 })
    cart.set('of Ada')
    await resetScope('user')
    cart.set('of Bob')
    await new Promise((r) => setTimeout(r, 20))
    expect(cart()).toBe('of Bob')
    nextPage()
    expect(useStorage('cart', '')()).toBe('of Bob')
  })

  it('a debounced write of the old user never lands', async () => {
    const draft = useStorage('draft', '', { writeDebounceMs: 10 })
    draft.set('of Ada')
    await resetScope('user')
    await new Promise((r) => setTimeout(r, 30))
    dispatchEvent(new Event('pagehide'))
    expect(localStorage.getItem('draft')).toBeNull()
  })

  describe.each([['useStorage', useStorage, localStorage], ['useSessionStorage', useSessionStorage, sessionStorage]] as const)(
    '%s in a page that leaves with a write waiting',
    (_name, hook, storage) => {
      const later = { writeDebounceMs: 5 }
      const stored = async (key: string): Promise<string | null> => {
        await new Promise((r) => setTimeout(r, 20))
        dispatchEvent(new Event('pagehide'))

        return storage.getItem(key)
      }

      it('typed just before the sign-out, or saved as the page leaves: neither is stored', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const [typed] = pageWith(() => [hook('typed', '', later), hook('saved', '', later)], ([, draft]) => draft!.set('of Ada'))
        typed!.set('of Ada')
        await resetScope('user')
        expect([await stored('typed'), await stored('saved')]).toEqual([null, null])
        expect(notes('typed')).toEqual([])
        // Nobody did anything wrong: no hint.
        expect(warn).not.toHaveBeenCalled()
      })

      it('perUser: false is stored', async () => {
        pageWith(() => hook('wide', '', { ...later, perUser: false })).set('yes')
        await resetScope('user')
        expect(await stored('wide')).toBe('"yes"')
      })

      it('without a sign-out it is stored', async () => {
        const page = effectScope()
        page.runInScope(() => hook('typed', '', later)).set('of Ada')
        page.dispose()
        expect(await stored('typed')).toBe('"of Ada"')
      })

      it('a signal the module holds too goes on for the next user', async () => {
        const cart = hook('cart', '', later)
        const same = pageWith(() => hook('cart', '', later))
        same.set('of Ada')
        await resetScope('user')
        expect(await stored('cart')).toBeNull()
        cart.set('of Bob')
        expect(await stored('cart')).toBe('"of Bob"')
      })
    },
  )

  it('a tab whose user was signed out in another tab stores nothing any more', () => {
    const cart = useStorage('cart', '')
    localStorage.setItem('pyreon:reset', 'another tab, just now')
    cart.set('of Ada, late')
    useCookie('seen', '').set('by Ada, late')
    expect(localStorage.getItem('cart')).toBeNull()
    expect(document.cookie).toBe('')
  })
})

it.each(Object.entries({ useStorage, useSessionStorage, useCookie, useCustom }))('%s: what is stored while another tab signs the user out is taken away again', async (_, hook) => {
  custom.clear()
  const cart = hook('cart', '')
  await signedOutElsewhereDuring(() => cart.set('of Ada'))
  expect([localStorage.getItem('cart'), sessionStorage.getItem('cart'), document.cookie, custom.get('cart')]).toEqual([null, null, '', undefined])
})

describe('values stored before the update to 0.60, without a note', () => {
  it('are read while nobody signed out, and cleared at the sign-out', async () => {
    localStorage.setItem('cart', '"of Ada"')
    document.cookie = `seen=${encodeURIComponent('"by Ada"')}; Path=/`
    expect(useStorage('cart', '')()).toBe('of Ada')
    expect(useCookie('seen', '')()).toBe('by Ada')
    await resetScope('user')
    expect(localStorage.getItem('cart')).toBeNull()
    expect(document.cookie).toBe('')
  })

  it('that no page read before a sign-out are not read after it', async () => {
    localStorage.setItem('cart', '"of Ada"')
    document.cookie = `seen=${encodeURIComponent('"by Ada"')}; Path=/`
    await resetScope('user')
    expect(useStorage('cart', '')()).toBe('')
    expect(useCookie('seen', '')()).toBe('')
    expect(localStorage.getItem('cart')).toBeNull()
    await expect.poll(() => document.cookie).toBe('')
  })

  it('a cookie the server sets after the sign-out is read', async () => {
    await resetScope('user')
    document.cookie = `seen=${encodeURIComponent('"by Bob"')}; Path=/`
    expect(useCookie('seen', '')()).toBe('by Bob')
  })

  it('one nobody can delete (another path) is refused until the server sets another value, for the next user', async () => {
    history.replaceState(null, '', '/shop/cart')
    document.cookie = `seen=${encodeURIComponent('"by Ada"')}; Path=/shop`
    await resetScope('user')
    expect(useCookie('seen', '')()).toBe('')
    nextPage()
    expect(useCookie('seen', '')()).toBe('')
    document.cookie = `seen=${encodeURIComponent('"by Bob"')}; Path=/shop`
    nextPage()
    expect(useCookie('seen', '')()).toBe('by Bob')
    document.cookie = 'seen=; Max-Age=-1; Path=/shop'
    history.replaceState(null, '', '/')
  })

  it('one of another path goes, once it was read with that path', async () => {
    history.replaceState(null, '', '/shop/cart')
    document.cookie = `seen=${encodeURIComponent('"by Ada"')}; Path=/shop`
    expect(useCookie('seen', '', { path: '/shop' })()).toBe('by Ada')
    nextPage()
    await resetScope('user')
    expect(document.cookie).toBe('')
    history.replaceState(null, '', '/')
  })

  it('one of an earlier user that stays although it was deleted keeps its note, so nobody reads it', async () => {
    history.replaceState(null, '', '/shop/cart')
    localStorage.setItem('pyreon:user-data:["cookie","seen","/"]', 'an earlier sign-out')
    document.cookie = `seen=${encodeURIComponent('"by Ada"')}; Path=/shop`
    for (let page = 0; page < 2; page++) {
      expect(useCookie('seen', '')()).toBe('')
      await new Promise((resolve) => setTimeout(resolve))
      nextPage()
    }
    document.cookie = 'seen=; Max-Age=-1; Path=/shop'
    history.replaceState(null, '', '/')
  })

  it('a key that is marked perUser: false later on stays', async () => {
    useStorage('theme', '').set('dark')
    nextPage()
    expect(useStorage('theme', '', { perUser: false })()).toBe('dark')
    await resetScope('user')
    expect(localStorage.getItem('theme')).toBe('"dark"')
  })
})

describe('a full localStorage', () => {
  it('stores nothing that cannot be noted, and tells onError', () => {
    const { setItem } = localStorage
    const failed: Error[] = []
    const full = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    Object.defineProperty(localStorage, 'setItem', { configurable: true, value: full })
    useCookie<string>('seen', '', { onError: (err) => void failed.push(err) }).set('yes')
    useStorage<string>('cart', '', { onError: (err) => void failed.push(err) }).set('of Ada')
    Object.defineProperty(localStorage, 'setItem', { configurable: true, value: setItem })
    expect(failed.map((err) => err.name)).toEqual(['QuotaExceededError', 'QuotaExceededError'])
    expect(document.cookie).toBe('')
    expect(localStorage.getItem('cart')).toBeNull()
  })
})
