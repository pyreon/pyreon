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

  it('a computed value is not inlined', () => {
    expect(generate('b.tsx', 'export default function B() { return null }\nconst T = 5\nexport const revalidate = T\n')).not.toContain('revalidate:')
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
    expect(buildRevalidateManifest([route('/a', '0'), route('/b', 'false'), route('/c', '30')], ['/a', '/b', '/c'])).toEqual({ '/b': false, '/c': 30 })
  })
})
