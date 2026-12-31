import { describe, expect, it } from 'vitest'
import {
  apiFilePathToPattern,
  generateApiRouteModule,
  isApiRoute,
  matchApiRoute,
} from '../api-routes'

describe('isApiRoute', () => {
  it('detects api/ .ts files', () => {
    expect(isApiRoute('api/posts.ts')).toBe(true)
  })

  it('detects nested api routes', () => {
    expect(isApiRoute('api/posts/[id].ts')).toBe(true)
  })

  it('rejects .tsx files', () => {
    expect(isApiRoute('api/posts.tsx')).toBe(false)
  })

  it('rejects non-api routes', () => {
    expect(isApiRoute('posts.ts')).toBe(false)
    expect(isApiRoute('about.tsx')).toBe(false)
  })

  it('detects .js files', () => {
    expect(isApiRoute('api/health.js')).toBe(true)
  })
})

describe('apiFilePathToPattern', () => {
  it('converts simple route', () => {
    expect(apiFilePathToPattern('api/posts.ts')).toBe('/api/posts')
  })

  it('converts index route', () => {
    expect(apiFilePathToPattern('api/posts/index.ts')).toBe('/api/posts')
  })

  it('converts dynamic param', () => {
    expect(apiFilePathToPattern('api/posts/[id].ts')).toBe('/api/posts/:id')
  })

  it('converts catch-all', () => {
    expect(apiFilePathToPattern('api/[...path].ts')).toBe('/api/:path*')
  })

  it('converts nested dynamic', () => {
    expect(apiFilePathToPattern('api/users/[id]/posts.ts')).toBe('/api/users/:id/posts')
  })
})

describe('matchApiRoute', () => {
  it('matches static paths', () => {
    expect(matchApiRoute('/api/posts', '/api/posts')).toEqual({})
  })

  it('rejects non-matching paths', () => {
    expect(matchApiRoute('/api/posts', '/api/users')).toBeNull()
  })

  it('extracts dynamic params', () => {
    expect(matchApiRoute('/api/posts/:id', '/api/posts/123')).toEqual({
      id: '123',
    })
  })

  it('extracts multiple params', () => {
    expect(matchApiRoute('/api/users/:userId/posts/:postId', '/api/users/1/posts/2')).toEqual({
      userId: '1',
      postId: '2',
    })
  })

  it('matches catch-all', () => {
    expect(matchApiRoute('/api/:path*', '/api/foo/bar/baz')).toEqual({
      path: 'foo/bar/baz',
    })
  })

  it.each([
    ['/api/město', '/api/m%C4%9Bsto'],
    [`/api/${'café'.normalize('NFD')}`, '/api/caf%C3%A9'],
    ['/api/a b', '/api/a%20b'],
    ['/api/faq?', '/api/faq%3F'],
    ['/api/a#b', '/api/a%23b'],
    ['/api/caf%C3%A9', '/api/caf%C3%A9'],
    ['/api/a%2Fb', '/api/a%2Fb'],
    ['/api/@acme', '/api/@acme'],
    ['/api/%40acme', '/api/%40acme'],
  ])('%s has the one address %s', (pattern, address) => {
    expect(matchApiRoute(pattern, address)).toEqual({})
    // What a request for it reads as, and no other text.
    expect(new URL(address, 'http://localhost').pathname).toBe(address)
  })

  it.each([
    ['/api/město', '/api/mesto'],
    ['/api/a/b', '/api/a%2Fb'],
    ['/api/@acme', '/api/%40acme'],
    ['/api/%40acme', '/api/@acme'],
    ['/api/faq?', '/api/faq'],
    ['/api/a#b', '/api/a'],
    ['/api/a\\b', '/api/a/b'],
    ['/api/a%2520b', '/api/a%20b'],
  ])('%s does not answer %s', (pattern, address) => {
    expect(matchApiRoute(pattern, address)).toBeNull()
  })

  it('a param after a name with an accent keeps the text that was sent', () => {
    expect(matchApiRoute('/api/město/:id', '/api/m%C4%9Bsto/%40a')).toEqual({ id: '%40a' })
  })

  it('rejects extra segments', () => {
    expect(matchApiRoute('/api/posts', '/api/posts/123')).toBeNull()
  })

  it('rejects missing segments', () => {
    expect(matchApiRoute('/api/posts/:id', '/api/posts')).toBeNull()
  })

  it('skips prototype-polluting param names (Z5 defense-in-depth)', () => {
    // Param NAMES come from the route file pattern (`[constructor].ts`),
    // so this is dev-controlled (not an attacker vector) — but a
    // `:constructor` / `:prototype` segment otherwise creates an OWN
    // `constructor`/`prototype` property shadowing the prototype chain
    // on the params object. The guard skips the dangerous names while
    // legitimate sibling params still resolve.
    const c = matchApiRoute('/api/:constructor', '/api/x')
    expect(c).not.toBeNull()
    expect(Object.hasOwn(c!, 'constructor')).toBe(false)
    expect(c).toEqual({})

    const p = matchApiRoute('/api/:prototype/:id', '/api/p/5')
    expect(p).toEqual({ id: '5' }) // dangerous skipped, safe kept
    expect(Object.hasOwn(p!, 'prototype')).toBe(false)

    // Catch-all variant.
    const ca = matchApiRoute('/api/:constructor*', '/api/a/b/c')
    expect(Object.hasOwn(ca!, 'constructor')).toBe(false)

    // Object.prototype itself is never touched.
    expect(({} as Record<string, unknown>).id).toBeUndefined()
  })
})

describe('generateApiRouteModule', () => {
  it('returns empty for no api routes', () => {
    const code = generateApiRouteModule(['index.tsx', 'about.tsx'], '/src/routes')
    expect(code).toContain('export const apiRoutes = []')
  })

  it('generates imports for api routes', () => {
    const code = generateApiRouteModule(['api/posts.ts', 'index.tsx'], '/src/routes')
    expect(code).toContain('import * as')
    expect(code).toContain('/src/routes/api/posts.ts')
    expect(code).toContain('pattern: "/api/posts"')
  })

  it('handles multiple api routes', () => {
    const code = generateApiRouteModule(
      ['api/posts.ts', 'api/users.ts', 'api/posts/[id].ts'],
      '/src/routes',
    )
    expect(code).toContain('pattern: "/api/posts"')
    expect(code).toContain('pattern: "/api/users"')
    expect(code).toContain('pattern: "/api/posts/:id"')
  })

  it('skips non-api files', () => {
    const code = generateApiRouteModule(['api/posts.ts', 'index.tsx', 'about.tsx'], '/src/routes')
    expect(code).not.toContain('index.tsx')
    expect(code).not.toContain('about.tsx')
  })
})

describe('matchApiRoute — prototype-safe params (Z5)', () => {
  // A route-pattern-derived param name is developer-controlled
  // (defense-in-depth, not an attacker vector), but
  // `params['constructor'] = 'x'` creates a real own-prop shadow.
  // Skip the dangerous names — consistent with the reconcile / i18n
  // deepMerge guards added in this sweep.
  it('skips a `:constructor` / `:prototype` param instead of shadowing it', () => {
    const c = matchApiRoute('/api/:constructor', '/api/x')
    expect(c).not.toBeNull()
    expect(Object.hasOwn(c as object, 'constructor')).toBe(false)
    expect(c).toEqual({})

    const pr = matchApiRoute('/api/:prototype', '/api/y')
    expect(Object.hasOwn(pr as object, 'prototype')).toBe(false)
  })

  it('still extracts safe params alongside a skipped dangerous one', () => {
    expect(matchApiRoute('/api/:constructor/:id', '/api/c/5')).toEqual({ id: '5' })
  })

  it('skips a dangerous catch-all param name', () => {
    const r = matchApiRoute('/api/:constructor*', '/api/a/b/c')
    expect(r).not.toBeNull()
    expect(Object.hasOwn(r as object, 'constructor')).toBe(false)
  })

  it('does not pollute Object.prototype via a __proto__ param', () => {
    matchApiRoute('/api/:__proto__', '/api/evil')
    expect(({} as Record<string, unknown>).evil).toBeUndefined()
    expect(Object.getPrototypeOf(matchApiRoute('/api/:__proto__', '/api/z') ?? {})).toBe(
      Object.prototype,
    )
  })
})
