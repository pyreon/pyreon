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

  it('`false` or a computed value is not inlined', () => {
    expect(generate('a.tsx', 'export default function A() { return null }\nexport const revalidate = false\n')).not.toContain('revalidate:')
    expect(generate('b.tsx', 'export default function B() { return null }\nconst T = 5\nexport const revalidate = T\n')).not.toContain('revalidate:')
  })
})
