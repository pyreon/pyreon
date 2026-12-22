/**
 * Zero reads a cookie by name in two places: the signed cookies (session,
 * preview, ISR's bypass) and the locale cookie. Both must agree with the
 * browser on which cookie has the name.
 */
import { cookieNameCases } from '@pyreon/test-utils/cookie-names'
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

describe('values', () => {
  it('spaces and tabs around a value are not part of it; anything else is', () => {
    expect(readCookie(request('sid= \tmine\t ; a=1'), 'sid')).toBe('mine')
    expect(readCookie(request('sid=\u00a0mine; a=1'), 'sid')).toBe('\u00a0mine')
    expect(parseCookies('sid= \tmine\t ; a=1').sid).toBe('mine')
  })

  it('a locale cookie without a usable value gives way to the next one', () => {
    expect(parseCookies('locale=; locale=de').locale).toBe('de')
    expect(parseCookies('locale=%E0%A4%A; locale=de').locale).toBe('de')
  })
})
