/**
 * `zero({ security })` as config: what it resolves to, what it refuses, and
 * how the build and the server entry combine theirs. The answers it produces
 * are in `security-default-answers.test.ts`, the files a host reads in
 * `security-static.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { validateZeroConfig } from '../config-validation'
import type { SecurityConfig, SecurityPlan } from '../security-headers'
import { resolveSecurity, staticSecurityHeaders, withSecurityHeaders } from '../security-headers'
import { mergeServerConfig, serializeServerConfig } from '../server-config'
import type { ZeroConfig } from '../types'

const plan = (config: ZeroConfig = {}): SecurityPlan => resolveSecurity(config) as SecurityPlan

const defaults = (security?: SecurityConfig): Record<string, string> => {
  const p = plan(security ? { security } : {})

  return staticSecurityHeaders(p, p.frame)
}

describe('resolveSecurity', () => {
  it('the defaults, and nothing else', () => {
    expect(defaults()).toEqual({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self)',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "object-src 'none'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
    })
    expect(plan().hsts).toBe('max-age=31536000')
  })

  it('`false` is no plan at all', () => {
    expect(resolveSecurity({ security: false })).toBeNull()
  })

  it.each([
    ['deny' as const, 'DENY', "frame-ancestors 'none'"],
    ['same-origin' as const, 'SAMEORIGIN', "frame-ancestors 'self'"],
    [["'self'", 'https://partner.example'], undefined, "frame-ancestors 'self' https://partner.example"],
  ])('frame %j decides both headers', (frame, xfo, ancestors) => {
    const headers = defaults({ frame })
    expect(headers['X-Frame-Options']).toBe(xfo)
    expect(headers['Content-Security-Policy']).toContain(ancestors)
  })

  it('frame: false sends neither, and keeps the rest of the policy', () => {
    const headers = defaults({ frame: false })
    expect(headers['X-Frame-Options']).toBeUndefined()
    expect(headers['Content-Security-Policy']).toBe("object-src 'none'; form-action 'self'; base-uri 'self'")
  })

  it('csp: false keeps the framing directive; report-only does not weaken it', () => {
    expect(defaults({ csp: false })['Content-Security-Policy']).toBe("frame-ancestors 'none'")
    const reported = defaults({ csp: { directives: { defaultSrc: ["'self'"] }, reportOnly: true } })
    expect(reported['Content-Security-Policy']).toBe("frame-ancestors 'none'")
    expect(reported['Content-Security-Policy-Report-Only']).toBe(
      "default-src 'self'; object-src 'none'; form-action 'self'; base-uri 'self'",
    )
  })

  it('csp directives merge over the baseline one by one', () => {
    const csp = defaults({ csp: { directives: { formAction: ["'self'", 'https://idp.example'], objectSrc: false } } })
    expect(csp['Content-Security-Policy']).toBe(
      "form-action 'self' https://idp.example; base-uri 'self'; frame-ancestors 'none'",
    )
  })

  it('headers: override one, remove one, remove all', () => {
    const some = defaults({ headers: { 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': false } })
    expect(some['Referrer-Policy']).toBe('no-referrer')
    expect(some['Permissions-Policy']).toBeUndefined()
    expect(some['X-Content-Type-Options']).toBe('nosniff')
    expect(Object.keys(defaults({ headers: false }))).toEqual(['X-Frame-Options', 'Content-Security-Policy'])
  })

  it('hsts options', () => {
    expect(plan({ security: { hsts: false } }).hsts).toBeNull()
    expect(plan({ security: { hsts: { maxAge: 60, includeSubDomains: true, preload: true } } }).hsts).toBe(
      'max-age=60; includeSubDomains; preload',
    )
  })

  const REFUSED: [string, ZeroConfig, RegExp][] = [
    ['X-Frame-Options in headers', { security: { headers: { 'X-Frame-Options': 'DENY' } as never } }, /belongs to `security\.frame`/],
    ['a CSP in headers', { security: { headers: { 'content-security-policy': 'x' } as never } }, /belongs to `security\.csp`/],
    ['HSTS in headers', { security: { headers: { 'Strict-Transport-Security': 'x' } as never } }, /belongs to `security\.hsts`/],
    ['an unknown header', { security: { headers: { 'X-Nope': 'x' } as never } }, /does not know "X-Nope"/],
    ['a header value with a line break', { security: { headers: { 'Referrer-Policy': 'a\r\nX-Evil: 1' } } }, /one non-empty line/],
    ['frameAncestors in csp', { security: { csp: { directives: { frameAncestors: ["'self'"] } as never } } }, /belongs to `security\.frame`/],
    ['a nonce placeholder', { security: { csp: { directives: { scriptSrc: ["'nonce'"] } } } }, /cspMiddleware/],
    ['a baked nonce', { security: { csp: { directives: { scriptSrc: ["'nonce-abc'"] } } } }, /cspMiddleware/],
    ['a source that ends the directive', { security: { csp: { directives: { scriptSrc: ['x; script-src *'] } } } }, /with `;` or `,`/],
    ['strict, which 0.60 does not have', { security: { csp: 'strict' as never } }, /must be `false`, 'baseline' or/],
    ['a frame origin with a space', { security: { frame: ['https://a.example https://b.example'] } }, /Each entry is an origin/],
    ['an empty frame list', { security: { frame: [] } }, /non-empty list/],
    ['a negative max-age', { security: { hsts: { maxAge: -1 } } }, /whole number of seconds/],
    ['a rule frame under security: false', { security: false, routeRules: { '/embed/**': { frame: false } } }, /no effect with `security: false`/],
    ['a bad rule frame', { routeRules: { '/embed/**': { frame: 'allow' as never } } }, /routeRules\["\/embed\/\*\*"\]\.frame/],
    ['a directive under its header name', { security: { csp: { directives: { 'form-action': ["'self'"] } as never } } }, /Write `formAction`/],
    ['a directive nobody knows', { security: { csp: { directives: { scripts: [] } as never } } }, /does not know "scripts"/],
  ]

  it.each(REFUSED)('refuses %s, in zero() and in createServer', (_what, config, message) => {
    expect(() => resolveSecurity(config)).toThrow(message)
    expect(() => validateZeroConfig(config)).toThrow(message)
  })
})

describe('an answer that already decided its framing', () => {
  const secure = (headers: Record<string, string>, config: ZeroConfig = {}): Headers =>
    withSecurityHeaders(new Response('x', { headers }), plan(config), new URL('http://a.example/x')).headers

  it('its own X-Frame-Options: no frame-ancestors beside it, the rest of the policy stays', () => {
    const headers = secure({ 'X-Frame-Options': 'SAMEORIGIN' })
    expect(headers.get('x-frame-options')).toBe('SAMEORIGIN')
    expect(headers.get('content-security-policy')).toBe("object-src 'none'; form-action 'self'; base-uri 'self'")
  })

  it('its own frame-ancestors: no X-Frame-Options beside it', () => {
    const own = "default-src 'self'; frame-ancestors https://partner.example"
    const headers = secure({ 'Content-Security-Policy': own })
    expect(headers.get('x-frame-options')).toBeNull()
    expect(headers.get('content-security-policy')).toBe(own)
  })

  it('its own policy without frame-ancestors: framing is still decided', () => {
    const denied = secure({ 'Content-Security-Policy': "default-src 'self'" })
    expect(denied.get('x-frame-options')).toBe('DENY')
    expect(denied.get('content-security-policy')).toBe("default-src 'self'")
    // A list of origins has no X-Frame-Options form, so it needs a policy.
    const listed = secure({ 'Content-Security-Policy': "default-src 'self'" }, { security: { frame: ['https://p.example'] } })
    expect(listed.get('x-frame-options')).toBeNull()
    expect(listed.get('content-security-policy')).toBe("default-src 'self', frame-ancestors https://p.example")
  })

  it('never edits the response it was given', () => {
    const shared = new Response('x')
    expect(withSecurityHeaders(shared, plan(), new URL('http://a.example/')).headers.get('x-frame-options')).toBe('DENY')
    expect(shared.headers.get('x-frame-options')).toBeNull()
    const failed = Response.error()
    expect(withSecurityHeaders(failed, plan(), new URL('http://a.example/'))).toBe(failed)
  })
})

describe('the config on its way to the server', () => {
  it('reaches the server bundle, `false` included', () => {
    const config: ZeroConfig = {
      security: { frame: 'same-origin', hsts: false },
      compression: false,
      routeRules: { '/embed/**': { frame: ['https://p.example'] } },
    }
    expect(serializeServerConfig(config)).toEqual({ value: config, dropped: [] })
    expect(serializeServerConfig({ security: false }).value.security).toBe(false)
  })

  it("the entry's own keys win one by one", () => {
    const filter = () => true
    const merged = mergeServerConfig(
      { security: { frame: 'same-origin', headers: { 'Referrer-Policy': 'no-referrer' } }, compression: { threshold: 10 } },
      { security: { headers: { 'Permissions-Policy': false } }, compression: { filter } },
    )
    expect(merged.security).toEqual({
      frame: 'same-origin',
      headers: { 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': false },
    })
    expect(merged.compression).toEqual({ threshold: 10, filter })
    expect(mergeServerConfig({ security: { frame: false } }, { security: false }).security).toBe(false)
    expect(mergeServerConfig({ compression: false }, { compression: {} }).compression).toEqual({})
    expect(mergeServerConfig({ security: { headers: false } }, { security: { frame: false } }).security).toEqual({
      headers: false,
      frame: false,
    })
  })

  it.each([
    [{ compression: { filter: () => true } }, /createServer\(\{ config: \{ compression: \{ filter \} \} \}\)/],
    [{ compression: { encodings: ['brotli'] } }, /`compression\.encodings` must be one of/],
    [{ compression: { threshold: '1kb' } }, /`compression\.threshold` must be a number/],
    [{ compression: true }, /`compression` must be `false` or an object/],
  ])('zero(%j) is refused', (config, message) => {
    expect(() => validateZeroConfig(config)).toThrow(message)
  })
})
