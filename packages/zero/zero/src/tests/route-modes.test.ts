// @vitest-environment node
/**
 * Phase 2 — route-level render modes. Locks the resolution contract shared
 * by the build (SSG entry's `__resolveRenderMode`) and the runtime
 * (`wirePerRouteModes`): leaf-first matched-chain walk, layout cascade,
 * app-mode default, and the static-deploy validation.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { describe, expect, it } from 'vitest'
import { matchesServedPath, ruleSpecificity } from '../route-globs'
import { matchesRouteGlob, matchRouteRule, matchRouteRules, formatRouteModeTable,
  assertModesSupported,
  collectRouteModes,
  resolveRenderModeForPath,
} from '../route-modes'

const C: ComponentFn = () => h('div', null, 'x')

function routes(): RouteRecord[] {
  return [
    {
      path: '/',
      component: C,
      children: [
        { path: '/', component: C },
        { path: '/about', component: C, meta: { renderMode: 'ssg' } },
        { path: '/dash', component: C, meta: { renderMode: 'spa' } },
        { path: '/pricing', component: C, meta: { renderMode: 'isr' } },
        {
          // Layout-level declaration cascades to descendants…
          path: '/blog',
          component: C,
          meta: { renderMode: 'ssg' },
          children: [
            { path: '/blog', component: C },
            { path: '/blog/:slug', component: C },
            // …unless a descendant declares its own.
            { path: '/blog/live', component: C, meta: { renderMode: 'ssr' } },
          ],
        },
        { path: '/plain', component: C },
      ],
    } as RouteRecord,
  ]
}

describe('resolveRenderModeForPath', () => {
  it('leaf declaration wins', () => {
    expect(resolveRenderModeForPath(routes(), '/about', 'ssr')).toBe('ssg')
    expect(resolveRenderModeForPath(routes(), '/dash', 'ssr')).toBe('spa')
    expect(resolveRenderModeForPath(routes(), '/pricing', 'ssr')).toBe('isr')
  })

  it('layout declaration cascades to undeclared descendants', () => {
    expect(resolveRenderModeForPath(routes(), '/blog', 'ssr')).toBe('ssg')
    expect(resolveRenderModeForPath(routes(), '/blog/hello-world', 'ssr')).toBe('ssg')
  })

  it('a descendant declaration beats the layout cascade', () => {
    expect(resolveRenderModeForPath(routes(), '/blog/live', 'ssr')).toBe('ssr')
  })

  it('undeclared routes resolve to the app mode (the zero-change default)', () => {
    expect(resolveRenderModeForPath(routes(), '/plain', 'ssr')).toBe('ssr')
    expect(resolveRenderModeForPath(routes(), '/plain', 'isr')).toBe('isr')
  })

  it('unmatched paths resolve to the app mode (404 handling is mode-agnostic)', () => {
    expect(resolveRenderModeForPath(routes(), '/no-such-route', 'ssr')).toBe('ssr')
  })

  it('a malformed meta.renderMode value is ignored, not honored', () => {
    const r: RouteRecord[] = [
      { path: '/x', component: C, meta: { renderMode: 'static' } } as never,
    ]
    expect(resolveRenderModeForPath(r, '/x', 'ssr')).toBe('ssr')
  })
})

describe('collectRouteModes', () => {
  it('classifies every page route with cascade + default applied', () => {
    const entries = collectRouteModes(routes(), 'ssr')
    const byPattern = Object.fromEntries(entries.map((e) => [e.pattern, e]))
    expect(byPattern['/about']).toEqual({ pattern: '/about', mode: 'ssg', declared: true, via: 'file' })
    expect(byPattern['/dash']).toEqual({ pattern: '/dash', mode: 'spa', declared: true, via: 'file' })
    expect(byPattern['/blog/:slug']).toEqual({
      pattern: '/blog/:slug',
      mode: 'ssg',
      declared: true, // inherited from the /blog layout — still a declaration
      via: 'file',
    })
    expect(byPattern['/blog/live']).toEqual({
      pattern: '/blog/live',
      mode: 'ssr',
      declared: true,
      via: 'file',
    })
    expect(byPattern['/plain']).toEqual({ pattern: '/plain', mode: 'ssr', declared: false })
  })

  it('has no entry for a layout, also not for one without a page', () => {
    const alone = { path: '/docs', component: C, layout: true, meta: { renderMode: 'ssr' } }

    expect(collectRouteModes([{ ...alone, children: [] }, { ...alone, children: [{ path: '/docs/start', component: C }] }] as RouteRecord[], 'ssg').map((e) => [e.pattern, e.mode])).toEqual([['/docs/start', 'ssr']])
  })
})

describe('assertModesSupported', () => {
  it("PASSES a static deploy whose declared modes are all 'ssg'/'spa'", () => {
    const entries = collectRouteModes(
      [
        { path: '/a', component: C, meta: { renderMode: 'ssg' } },
        { path: '/b', component: C, meta: { renderMode: 'spa' } },
        { path: '/c', component: C },
      ] as RouteRecord[],
      'ssg',
    )
    expect(() => assertModesSupported(entries, 'ssg')).not.toThrow()
  })

  it("FAILS LOUDLY when a static deploy declares an 'ssr' or 'isr' route", () => {
    const entries = collectRouteModes(
      [
        { path: '/a', component: C, meta: { renderMode: 'ssr' } },
        { path: '/b', component: C, meta: { renderMode: 'isr' } },
      ] as RouteRecord[],
      'ssg',
    )
    expect(() => assertModesSupported(entries, 'ssg')).toThrow(
      /\[Pyreon\].*2 route\(s\) declare a server render mode/s,
    )
    expect(() => assertModesSupported(entries, 'ssg')).toThrow(/\/a \(renderMode: 'ssr'\)/)
    expect(() => assertModesSupported(entries, 'ssg')).toThrow(/zero\(\{ mode: 'ssr' \}\)/)
  })

  it('never throws for server-capable app modes', () => {
    const entries = collectRouteModes(
      [{ path: '/a', component: C, meta: { renderMode: 'ssr' } }] as RouteRecord[],
      'ssr',
    )
    expect(() => assertModesSupported(entries, 'ssr')).not.toThrow()
    expect(() => assertModesSupported(entries, 'isr')).not.toThrow()
  })
})

describe('formatRouteModeTable', () => {
  const entries = [
    { pattern: '/', mode: 'ssg' as const, declared: false },
    { pattern: '/dash', mode: 'ssr' as const, declared: true },
    { pattern: '/posts/:id', mode: 'isr' as const, declared: true },
  ]

  it('renders counts header + one glyph line per route', () => {
    const lines = formatRouteModeTable(entries, 'ssg')
    expect(lines[0]).toContain('Route modes · app: ssg ·')
    expect(lines[0]).toContain('1 ssg ○')
    expect(lines[0]).toContain('1 ssr λ')
    expect(lines[0]).toContain('1 isr ⟳')
    expect(lines).toHaveLength(4)
    expect(lines.find((l) => l.includes('/dash'))).toContain('λ')
    expect(lines.find((l) => l.includes('/dash'))).toContain('(declared)')
    // matching the app mode → no declared marker even when declared
    expect(lines.find((l) => l.includes('/posts/:id'))).toContain('⟳')
  })

  it('collapses to the counts line above maxRows', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({
      pattern: `/p${i}`,
      mode: 'ssg' as const,
      declared: false,
    }))
    const lines = formatRouteModeTable(many, 'ssg', 40)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('50 ssg')
  })

  it('returns [] for no entries', () => {
    expect(formatRouteModeTable([], 'ssr')).toEqual([])
  })
})

describe('assertModesSupported per-route fix lines (Tier-2 E)', () => {
  it('each offender line carries a pasteable fix', () => {
    expect(() =>
      assertModesSupported(
        [
          { pattern: '/live', mode: 'ssr', declared: true },
          { pattern: '/feed', mode: 'isr', declared: true },
        ],
        'ssg',
      ),
    ).toThrow(/\/live \(renderMode: 'ssr'\) → change to `export const renderMode = 'ssg'`/)
  })
})

describe('routeRules (Tier-4)', () => {
  describe('matchesRouteGlob', () => {
    it('exact, one-segment *, any-depth **', () => {
      expect(matchesRouteGlob('/blog', '/blog')).toBe(true)
      expect(matchesRouteGlob('/blog/*', '/blog/post')).toBe(true)
      expect(matchesRouteGlob('/blog/*', '/blog/a/b')).toBe(false)
      expect(matchesRouteGlob('/blog/**', '/blog/a/b')).toBe(true)
      expect(matchesRouteGlob('/blog/**', '/blog')).toBe(true) // zero depth
      expect(matchesRouteGlob('/blog/*', '/shop/post')).toBe(false)
    })

    it('wildcards match route-pattern param segments (:slug)', () => {
      expect(matchesRouteGlob('/blog/*', '/blog/:slug')).toBe(true)
      expect(matchesRouteGlob('/blog/**', '/blog/:slug')).toBe(true)
    })
  })

  describe('matchRouteRules — most-specific-first', () => {
    const rules = {
      '/**': { renderMode: 'ssr' as const },
      '/blog/**': { renderMode: 'isr' as const },
      '/blog/drafts': { renderMode: 'spa' as const },
    }
    it('exact beats glob beats catch-all', () => {
      expect(matchRouteRules(rules, '/blog/drafts')).toBe('spa')
      expect(matchRouteRules(rules, '/blog/post-1')).toBe('isr')
      expect(matchRouteRules(rules, '/about')).toBe('ssr')
    })
    it('an exact key wins over every pattern that is for its page too, whatever the order they are written in', () => {
      const exact = {
        '/**': { renderMode: 'ssr' as const },
        '/docs/**': { renderMode: 'ssg' as const },
        '/docs/*/**': { renderMode: 'ssg' as const },
        '/**/docs/**': { renderMode: 'ssg' as const },
        '/': { renderMode: 'spa' as const },
        '/docs': { renderMode: 'isr' as const },
        '/docs/api': { renderMode: 'spa' as const },
      }
      for (const table of [exact, Object.fromEntries(Object.entries(exact).reverse())]) {
        expect(matchRouteRules(table, '/')).toBe('spa')
        expect(matchRouteRules(table, '/docs')).toBe('isr')
        expect(matchRouteRules(table, '/docs/api')).toBe('spa')
        expect(matchRouteRules(table, '/docs/intro')).toBe('ssg')
        expect(matchRouteRules(table, '/about')).toBe('ssr')
      }
    })
    it('between patterns, the one with more segments that are named or `*` wins, then the one with more names', () => {
      const winner = (path: string, ...globs: string[]): (string | undefined)[] =>
        [globs, globs.toReversed()].map((keys) => matchRouteRule(Object.fromEntries(keys.map((glob) => [glob, { renderMode: 'spa' as const }])), path, 'renderMode')?.glob)
      expect(winner('/about', '/*', '/*/**')).toEqual(['/*', '/*'])
      expect(winner('/docs/a', '/docs/*', '/docs/*/**', '/docs/**', '/**/docs/**', '/**')).toEqual(['/docs/*', '/docs/*'])
      expect(winner('/docs/a', '/docs/**', '/**/docs/**')).toEqual(['/docs/**', '/docs/**'])
      expect(winner('/docs/a', '/*/*', '/docs/**')).toEqual(['/*/*', '/*/*'])
      expect(winner('/docs/a', '/*/a', '/*/*')).toEqual(['/*/a', '/*/a'])
      // For the same paths: the one that is written first.
      expect(winner('/about', '/**/*', '/*/**')).toEqual(['/**/*', '/*/**'])
    })

    it('a pattern whose paths are all paths of another is above it: every pair of up to four segments', () => {
      const upTo = (length: number, names: string[]): string[] => {
        const all = ['']
        for (const path of all) if (path.split('/').length <= length) all.push(...names.map((name) => `${path}/${name}`))

        return all.map((path) => path || '/')
      }
      // `z` stands for every other name.
      const paths = upTo(7, ['a', 'b', 'z'])
      const globs = upTo(4, ['a', 'b', '*', '**']).map((glob) => {
        const bits = paths.map((path) => (matchesRouteGlob(glob, path) ? '1' : '0')).join('')

        return { glob, paths: BigInt(`0b${bits}`), place: ruleSpecificity(glob) }
      })
      const wrong: string[] = []
      let inside = 0
      for (const one of globs) {
        for (const other of globs) {
          if ((one.paths & other.paths) !== one.paths) continue
          inside++
          const isRight = one.paths === other.paths ? one.place === other.place : one.place > other.place
          if (!isRight) wrong.push(`${one.glob} in ${other.glob}`)
        }
      }
      expect(wrong).toEqual([])
      expect(inside).toBeGreaterThan(1000)
    })

    it('a key for one page decides for the files of that page too, beside every pattern of up to four segments', () => {
      const globs = ['/']
      for (const glob of globs) if (glob.split('/').length < 5) globs.push(...['a', 'b', '*', '**'].map((segment) => `${glob === '/' ? '' : glob}/${segment}`))
      const wrong: string[] = []
      let both = 0
      for (const page of globs.filter((glob) => !glob.includes('*'))) {
        const files = page === '/' ? ['/index.html'] : [`${page}/index.html`, `${page}.html`]
        for (const file of files) {
          expect([page, file, matchesServedPath(page, file)]).toEqual([page, file, true])
          for (const glob of globs) {
            if (!glob.includes('*') || !matchesServedPath(glob, file)) continue
            both++
            if (ruleSpecificity(page) <= ruleSpecificity(glob)) wrong.push(`${glob} beside ${page} at ${file}`)
          }
        }
      }
      expect(wrong).toEqual([])
      expect(both).toBeGreaterThan(1000)
    })

    it('undefined without rules or without a match carrying renderMode', () => {
      expect(matchRouteRules(undefined, '/x')).toBeUndefined()
      expect(matchRouteRules({ '/a/**': {} }, '/a/b')).toBeUndefined()
    })
  })

  describe('precedence: file export > routeRules > app mode', () => {
    const Comp: ComponentFn = () => h('div', null, 'x')
    const routes: RouteRecord[] = [
      { path: '/declared', component: Comp, meta: { renderMode: 'ssg' } } as never,
      { path: '/ruled', component: Comp } as never,
      { path: '/plain', component: Comp } as never,
    ]
    const rules = { '/declared': { renderMode: 'isr' as const }, '/ruled': { renderMode: 'isr' as const } }

    it('resolveRenderModeForPath honors the chain', () => {
      expect(resolveRenderModeForPath(routes, '/declared', 'ssr', rules)).toBe('ssg') // file wins
      expect(resolveRenderModeForPath(routes, '/ruled', 'ssr', rules)).toBe('isr') // rule
      expect(resolveRenderModeForPath(routes, '/plain', 'ssr', rules)).toBe('ssr') // app
    })

    it('collectRouteModes marks rule-sourced entries', () => {
      const entries = collectRouteModes(routes, 'ssr', rules)
      const by = new Map(entries.map((e) => [e.pattern, e]))
      expect(by.get('/declared')).toMatchObject({ mode: 'ssg', declared: true, via: 'file' })
      expect(by.get('/ruled')).toMatchObject({ mode: 'isr', declared: true, via: 'rule' })
      expect(by.get('/plain')).toMatchObject({ mode: 'ssr', declared: false })
    })

    it('assertModesSupported names the offending rule', () => {
      const entries = collectRouteModes(routes, 'ssg', { '/ruled': { renderMode: 'ssr' as const } })
      expect(() => assertModesSupported(entries, 'ssg')).toThrow(/via routeRules.*zero\(\{ routeRules \}\)/)
    })
  })
})
