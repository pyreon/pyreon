import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setCookieSource, useCookie } from '../index'
import { _resetRegistry } from '../internal'

function clearAllCookies(): void {
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0]?.trim()
    if (name) {
      document.cookie = `${name}=; max-age=0; path=/`
    }
  }
}

describe('useCookie', () => {
  beforeEach(() => {
    _resetRegistry()
    clearAllCookies()
  })

  afterEach(() => {
    _resetRegistry()
    clearAllCookies()
  })

  it('returns default value when cookie does not exist', () => {
    const locale = useCookie('locale', 'en')
    expect(locale()).toBe('en')
  })

  it('reads existing cookie value', () => {
    document.cookie = `locale=${encodeURIComponent(JSON.stringify('de'))}; path=/`
    const locale = useCookie('locale', 'en')
    expect(locale()).toBe('de')
  })

  it('a malformed percent-escape in one cookie does not break the others', () => {
    // `%E0%A4%A` is an incomplete percent-escape — decodeURIComponent throws on
    // it. document.cookie mixes in cookies set by any code on the origin, so
    // one bad entry must not take down every cookie read.
    document.cookie = `good=${encodeURIComponent(JSON.stringify('hello'))}; path=/`
    document.cookie = `bad=%E0%A4%A; path=/`
    document.cookie = `other=${encodeURIComponent(JSON.stringify('world'))}; path=/`
    // Bisect: before the decode guard, parseCookies threw on `bad`, so EVERY
    // read returned the default (or threw) — `good`/`other` would read the
    // default, not their real value.
    expect(useCookie('good', 'DEFAULT_GOOD')()).toBe('hello')
    expect(useCookie('other', 'DEFAULT_OTHER')()).toBe('world')
    // The malformed one degrades gracefully; it never throws.
    expect(() => useCookie('bad', 'DEFAULT_BAD')()).not.toThrow()
  })

  it('.set() updates signal and writes cookie', () => {
    const locale = useCookie('locale', 'en')
    locale.set('fr')
    expect(locale()).toBe('fr')
    expect(document.cookie).toContain('locale')
  })

  it('.remove() deletes cookie and resets to default', () => {
    const locale = useCookie('locale', 'en')
    locale.set('fr')
    locale.remove()
    expect(locale()).toBe('en')
  })

  it('returns same signal instance for same key', () => {
    const a = useCookie('locale', 'en')
    const b = useCookie('locale', 'en')
    expect(a).toBe(b)
  })

  it('works with objects', () => {
    const prefs = useCookie('prefs', { dark: false })
    prefs.set({ dark: true })
    expect(prefs()).toEqual({ dark: true })
  })

  it('.update() works', () => {
    const count = useCookie('count', 0)
    count.update((n) => n + 1)
    expect(count()).toBe(1)
  })

  it('.peek() reads without subscribing', () => {
    const locale = useCookie('locale', 'en')
    expect(locale.peek()).toBe('en')
  })

  it('respects maxAge option', () => {
    const locale = useCookie('locale', 'en', { maxAge: 3600 })
    locale.set('de')
    expect(document.cookie).toContain('locale')
  })

  it('respects secure option', () => {
    const token = useCookie('token', '', { secure: true })
    token.set('abc123')
    expect(token()).toBe('abc123')
  })

  it('respects expires option', () => {
    const future = new Date(Date.now() + 86400000)
    const sig = useCookie('exp', 'val', { expires: future })
    sig.set('updated')
    expect(sig()).toBe('updated')
  })

  it('respects domain option on set and remove', () => {
    const sig = useCookie('dom', 'val', { domain: 'example.com' })
    sig.set('updated')
    expect(sig()).toBe('updated')
    sig.remove()
    expect(sig()).toBe('val')
  })

  it('.subscribe() works', () => {
    const sig = useCookie('sub', 'a')
    let called = false
    const unsub = sig.subscribe(() => {
      called = true
    })
    sig.set('b')
    expect(called).toBe(true)
    unsub()
  })

  it('.direct() works', () => {
    const sig = useCookie('dir', 'a')
    let called = false
    const unsub = sig.direct(() => {
      called = true
    })
    sig.set('b')
    expect(called).toBe(true)
    unsub()
  })

  it('.debug() returns debug info', () => {
    const sig = useCookie('dbg', 'test')
    expect(sig.debug().value).toBe('test')
  })

  it('.label can be set and read', () => {
    const sig = useCookie('lbl', 'val')
    sig.label = 'my-cookie'
    expect(sig.label).toBe('my-cookie')
  })
})

describe('setCookieSource (SSR)', () => {
  beforeEach(() => {
    _resetRegistry()
  })

  afterEach(() => {
    _resetRegistry()
    setCookieSource(null)
  })

  it('takes an accessor or null; refuses a string, which every request in flight would share (#5068)', () => {
    expect(() => setCookieSource(() => 'locale=de; theme=dark')).not.toThrow()
    expect(() => setCookieSource(null)).not.toThrow()
    expect(() => setCookieSource('foo=bar' as unknown as () => string)).toThrow(
      '[Pyreon] setCookieSource() takes an accessor or null, not a string',
    )
  })

})
