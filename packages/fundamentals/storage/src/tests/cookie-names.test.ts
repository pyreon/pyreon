// @vitest-environment node
/**
 * `useCookie(key)` reads the cookie the browser has under that name. Node
 * environment: the header comes from `setCookieSource`, so it can hold any
 * character. The browser path parses `document.cookie` with the same function.
 */
import { cookieNameCases, cookieValueCases } from '@pyreon/test-utils/cookie-names'
import { afterEach, describe, expect, it } from 'vitest'
import { setCookieSource, useCookie } from '../cookie'
import { _resetRegistry } from '../registry'

/** What `useCookie(key)` reads from `header` on a fresh page load. */
function read(header: string, key: string): string {
  _resetRegistry()
  setCookieSource(() => header)

  return useCookie(key, 'default', { deserializer: (raw) => raw })()
}

afterEach(() => {
  _resetRegistry()
  setCookieSource(null)
})

describe.each(['sid', '__Host-sid'])('a cookie named %s', (name) => {
  it.each(cookieNameCases(name))('$title', ({ header, expected }) => {
    expect(read(header, name)).toBe(expected ?? 'default')
  })
})

describe('the value of a cookie', () => {
  it.each(cookieValueCases('sid'))('$title', ({ header, expected }) => {
    expect(read(header, 'sid')).toBe(expected)
  })
})

describe('names document.cookie can hold and a header cannot', () => {
  it.each([
    ['an em space', '\u2003'],
    ['a zero-width no-break space', '\ufeff'],
  ])('%s is part of the name', (_label, char) => {
    expect(read(`${char}sid=other`, 'sid')).toBe('default')
    expect(read(`sid${char}=other; sid=mine`, 'sid')).toBe('mine')
  })
})

describe('percent-encoded names', () => {
  it('are decoded, as useCookie writes them', () => {
    expect(read('my%20key=mine', 'my key')).toBe('mine')
    expect(read('__Host-my%20key=mine', '__Host-my key')).toBe('mine')
  })

  it.each([
    ['%5F%5FHost-sid', '__Host-sid'],
    ['_%5fSecure-sid', '__Secure-sid'],
    ['__%48ost-sid', '__Host-sid'],
    ['__host%2dsid', '__host-sid'],
    ['__Host-%48ttp-sid', '__Host-Http-sid'],
  ])('%s is not read as %s: a prefix counts only as written', (written, key) => {
    expect(read(`${written}=other`, key)).toBe('default')
    expect(read(`${written}=other; ${key}=mine`, key)).toBe('mine')
  })
})
