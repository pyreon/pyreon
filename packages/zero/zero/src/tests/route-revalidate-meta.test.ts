/**
 * #5083 review (4): a route's `export const revalidate = N` reaches the
 * runtime as `meta.revalidate`, so the ISR cache uses that route's own window
 * (and the shared CDN window follows it). It used to feed only the build-time
 * manifest, and the runtime applied the app's `isr.revalidate` to every route.
 */
import { describe, expect, it } from 'vitest'
import { detectRouteExports, generateRouteModuleFromRoutes, parseFileRoutes } from '../fs-router'

function generate(file: string, src: string): string {
  const exp = new Map([[file, detectRouteExports(src, file)]])

  return generateRouteModuleFromRoutes(parseFileRoutes([file], 'ssr', exp), '/app/routes')
}

describe('export const revalidate → meta.revalidate', () => {
  it('a number literal is inlined into the route meta', () => {
    expect(generate('news.tsx', 'export default function N() { return null }\nexport const revalidate = 10\n')).toMatch(/meta: \{ revalidate: 10 \}/)
  })

  it('joins the meta a literal meta / renderMode already produced', () => {
    const code = generate('news.tsx', "export default function N() { return null }\nexport const renderMode = 'isr'\nexport const revalidate = 30\n")
    expect(code).toMatch(/meta: \{ renderMode: 'isr', revalidate: 30 \}/)
  })

  it.each([
    ['1e3', '1000'],
    ['0.5', '0.5'],
    ['86_400', '86400'],
    ['3_600 as const', '3600'],
    ['0x3c', '60'],
    ['60.', '60'],
    ['(60) satisfies number', '60'],
  ])('the number a literal DENOTES is inlined: %s', (literal, value) => {
    expect(generate('k.tsx', `export default function K() { return null }\nexport const revalidate = ${literal}\n`)).toContain(`meta: { revalidate: ${value} }`)
  })

  it('the export-list const form is statically resolvable and inlined', () => {
    expect(generate('l.tsx', 'export default function L() { return null }\nconst revalidate = 30\nexport { revalidate }\n')).toContain('meta: { revalidate: 30 }')
    expect(generate('m.tsx', 'export default function M() { return null }\nconst ttl = 45\nexport { ttl as revalidate }\n')).toContain('meta: { revalidate: 45 }')
  })

  it.each([
    ['a computed value', 'const T = 5\nexport const revalidate = T', 'is not a literal'],
    ['a string', "export const revalidate = '60'", 'is not a literal'],
    ['a negative number', 'export const revalidate = -5', 'is not a literal'],
    ['true', 'export const revalidate = true', 'is not a literal'],
    ['export let', 'export let revalidate = 60', 'is declared with `let`: declare it `const`'],
    ['an export-list let', 'let revalidate = 60\nexport { revalidate }', 'is declared with `let`'],
    ['a re-export', "export { revalidate } from './ttl'", 'is re-exported from another module'],
  ])('%s is a [Pyreon] build error naming the route, saying what to write', (_label, decl, phrase) => {
    expect(() => generate('bad.tsx', `export default function B() { return null }\n${decl}\n`)).toThrow(/^\[Pyreon\] Route "bad\.tsx": `revalidate`/)
    expect(() => generate('bad.tsx', `export default function B() { return null }\n${decl}\n`)).toThrow(phrase)
  })

  it('the shared parser is anchored as a whole (no prefix or suffix matches)', async () => {
    const { parseRevalidateLiteral } = await import('../revalidate-literal')
    for (const bad of ['12abc', 'xfalse', 'false1', '1 2', '', '-1', 'Infinity', 'NaN', '1e999', '0x10', '0b11', '0o7']) expect(parseRevalidateLiteral(bad), bad).toBeNull()
    expect([parseRevalidateLiteral('60'), parseRevalidateLiteral('1e3'), parseRevalidateLiteral('false'), parseRevalidateLiteral('0')]).toEqual([60, 1000, false, 0])
  })
})

describe('route revalidate semantics at runtime (#5083 review 5)', () => {
  it('`0` = never cached: every request renders (BYPASS); `false` = cached until revalidated (never STALE)', async () => {
    const { h } = await import('@pyreon/core')
    const { vi } = await import('vitest')
    const { createServer } = await import('../entry-server')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const s = createServer({
        routes: [
          { path: '/zero', component: () => h('p', null, 'z'), meta: { revalidate: 0 } },
          { path: '/forever', component: () => h('p', null, 'f'), meta: { revalidate: false } },
        ],
        config: { mode: 'isr', ssr: { mode: 'string' }, isr: { revalidate: 60 } },
      })
      const state = async (path: string) => {
        const res = await s(new Request(`http://localhost${path}`))
        await res.text()
        return res.headers.get('x-isr-cache')
      }
      expect([await state('/zero'), await state('/zero')]).toEqual(['BYPASS', 'BYPASS'])
      expect(await state('/forever')).toBe('MISS')
      vi.setSystemTime(Date.now() + 10 * 365 * 86_400_000)
      expect(await state('/forever')).toBe('HIT')
    } finally {
      vi.useRealTimers()
    }
  })

  it('`false` is inlined too; the build manifest keeps `false` and drops `0` (never cached: nothing to revalidate)', async () => {
    expect(generate('c.tsx', 'export default function C() { return null }\nexport const revalidate = false\n')).toMatch(/meta: \{ revalidate: false \}/)
    const { buildRevalidateManifest } = await import('../ssg-plugin')
    const route = (urlPath: string, literal: string) => ({ urlPath, isLayout: false, isError: false, isLoading: false, isNotFound: false, exports: { revalidateLiteral: literal } })
    expect(buildRevalidateManifest([route('/a', '0'), route('/b', 'false'), route('/c', '30'), route('/d', '1e3')], ['/a', '/b', '/c', '/d'])).toEqual({ '/b': false, '/c': 30, '/d': 1000 })
  })
})
