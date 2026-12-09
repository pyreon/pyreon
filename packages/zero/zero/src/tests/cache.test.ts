import { describe, expect, it, vi } from 'vitest'
import { cacheMiddleware } from '../cache'
import { matchGlob } from '../internal-server'

describe('matchGlob', () => {
  it('matches simple wildcard patterns', () => {
    expect(matchGlob('/api/*', '/api/users')).toBe(true)
    expect(matchGlob('/api/*', '/api/users/123')).toBe(true)
    expect(matchGlob('/api/*', '/about')).toBe(false)
  })

  it('matches exact paths', () => {
    expect(matchGlob('/about', '/about')).toBe(true)
    expect(matchGlob('/about', '/about/team')).toBe(false)
    expect(matchGlob('/about', '/')).toBe(false)
  })

  it('matches single-character wildcards', () => {
    expect(matchGlob('/user?', '/user1')).toBe(true)
    expect(matchGlob('/user?', '/userA')).toBe(true)
    expect(matchGlob('/user?', '/user')).toBe(false)
    expect(matchGlob('/user?', '/user12')).toBe(false)
  })

  it('handles dots in patterns (escaped properly)', () => {
    expect(matchGlob('/file.txt', '/file.txt')).toBe(true)
    expect(matchGlob('/file.txt', '/fileXtxt')).toBe(false)
  })

  it('handles multiple wildcards', () => {
    expect(matchGlob('/*/files/*', '/user/files/doc')).toBe(true)
    expect(matchGlob('/*/files/*', '/admin/files/report.pdf')).toBe(true)
  })

  it('matches root path', () => {
    expect(matchGlob('/', '/')).toBe(true)
    expect(matchGlob('/', '/about')).toBe(false)
  })

  it('handles patterns with special regex characters', () => {
    expect(matchGlob('/api/v1+v2', '/api/v1+v2')).toBe(true)
    expect(matchGlob('/api/v1+v2', '/api/v11v2')).toBe(false)
    expect(matchGlob('/path(1)', '/path(1)')).toBe(true)
    expect(matchGlob('/price$10', '/price$10')).toBe(true)
  })

  it('handles patterns with brackets', () => {
    expect(matchGlob('/api/[id]', '/api/[id]')).toBe(true)
    expect(matchGlob('/api/[id]', '/api/123')).toBe(false)
  })
})

describe('cacheMiddleware — explicit per-path overrides only (#5083)', () => {
  const ctx = (path: string) => {
    const url = new URL(`http://localhost${path}`)
    return { req: new Request(url), url, path, headers: new Headers(), locals: {} }
  }

  it('leaves a page no rule names alone: its render mode decides', async () => {
    // The pre-#5083 default stamped `no-cache` here, which the ISR cache
    // reads as "do not store" — a scaffolded ISR app never cached.
    const c = ctx('/about')
    await cacheMiddleware()(c)
    expect(c.headers.get('Cache-Control')).toBeNull()
  })

  it('sets the first matching rule', async () => {
    const mw = cacheMiddleware({
      rules: [
        { match: '/docs/*', control: 'public, s-maxage=300' },
        { match: '/*', control: 'no-store' },
      ],
    })
    const docs = ctx('/docs/intro')
    await mw(docs)
    expect(docs.headers.get('Cache-Control')).toBe('public, s-maxage=300')
    const other = ctx('/account')
    await mw(other)
    expect(other.headers.get('Cache-Control')).toBe('no-store')
  })

  it('warns once per call about removed options and ignores them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const mw = cacheMiddleware({ pages: 60, staleWhileRevalidate: 120 } as never)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]![0])).toContain('pages, staleWhileRevalidate no longer exist')
      const c = ctx('/')
      await mw(c)
      expect(c.headers.get('Cache-Control')).toBeNull()
    } finally {
      warn.mockRestore()
    }
  })
})
