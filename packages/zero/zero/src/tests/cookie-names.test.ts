/**
 * Zero reads a cookie by name in two places: the signed cookies (session,
 * preview, ISR's bypass) and the locale cookie. Both must agree with the
 * browser on which cookie has the name.
 */
import { cookieNameCases, cookieValueCases } from '@pyreon/test-utils/cookie-names'
import { describe, expect, it } from 'vitest'
import { parseCookies } from '../locale-negotiation'
import { readCookie } from '../utils/signed-cookie'

const request = (cookie: string): Request => new Request('https://app.test/', { headers: { cookie } })

describe.each(['sid', '__Host-sid'])('a cookie named %s', (name) => {
  it.each(cookieNameCases(name))('signed cookies: $title', ({ header, expected }) => {
    expect(readCookie(request(header), name) ?? undefined).toBe(expected)
  })

  it.each(cookieNameCases(name))('locale cookie: $title', ({ header, expected }) => {
    expect(parseCookies(header)[name]).toBe(expected)
  })
})

describe('the value of a cookie', () => {
  it.each(cookieValueCases('sid'))('signed cookies: $title', ({ header, expected }) => {
    expect(readCookie(request(header), 'sid')).toBe(expected)
  })

  // The one exception: a locale nobody can read is no preference, so the next cookie counts.
  it.each(cookieValueCases('sid'))('locale cookie: $title', ({ header, expected, usable }) => {
    expect(parseCookies(header).sid).toBe(usable ? expected : 'other')
  })
})
