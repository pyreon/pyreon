import { parseFileRoutes } from '../fs-router'
import { createPageFinder } from '../page-paths'
import { buildRevalidateManifest } from '../ssg-plugin'

describe('createPageFinder', () => {
  it.each<[path: string, files: string[], page: string | null]>([
    // An index page and the catch-all beside it.
    ['/', ['index.tsx', '[...slug].tsx'], 'index.tsx'],
    ['/x/y', ['index.tsx', '[...slug].tsx'], '[...slug].tsx'],
    ['/docs', ['docs/index.tsx', 'docs/[...slug].tsx'], 'docs/index.tsx'],
    ['/docs/', ['docs/index.tsx', 'docs/[...slug].tsx'], 'docs/index.tsx'],
    ['/docs/a/b', ['docs/index.tsx', 'docs/[...slug].tsx'], 'docs/[...slug].tsx'],
    ['/docs', ['docs.tsx', 'docs/[...slug].tsx'], 'docs.tsx'],
    ['/de', ['[lang]/index.tsx', '[lang]/[...slug].tsx'], '[lang]/index.tsx'],
    // A catch-all needs a segment of its own.
    ['/', ['[...slug].tsx'], null],
    ['/docs', ['docs/[...slug].tsx'], null],
    // The same number of fixed segments in both patterns.
    ['/posts/about', ['posts/[id].tsx', '[lang]/about.tsx'], 'posts/[id].tsx'],
    ['/a/1', ['a/[id].tsx', 'a/[...rest].tsx'], 'a/[id].tsx'],
    ['/a/1/b', ['a/[...rest].tsx', 'a/[id]/b.tsx'], 'a/[id]/b.tsx'],
    // Parameters as `getStaticPaths` returns them, not percent-encoded.
    ['/posts/a b', ['posts/[id].tsx'], 'posts/[id].tsx'],
    ['/posts/é', ['posts/[id].tsx'], 'posts/[id].tsx'],
    // No page.
    ['/posts/1/2', ['posts/[id].tsx'], null],
    ['/', ['_layout.tsx', '_404.tsx', 'about.tsx'], null],
  ])('%s with %j is served by %s', (path, files, page) => {
    // The scan order is the file system's: it must not matter.
    for (const order of [files, [...files].reverse()]) {
      expect(createPageFinder(parseFileRoutes(order, 'ssg'))(path)?.filePath ?? null).toBe(page)
    }
  })

  it('gives the revalidate manifest the value of the index page, not of the catch-all', () => {
    const routes = parseFileRoutes(['docs/index.tsx', 'docs/[...slug].tsx'], 'ssg').map((route) => ({
      ...route,
      exports: { revalidateLiteral: route.filePath === 'docs/index.tsx' ? '60' : '3600' },
    }))
    expect(buildRevalidateManifest(routes, ['/docs', '/docs/a'])).toEqual({ '/docs': 60, '/docs/a': 3600 })
  })
})
