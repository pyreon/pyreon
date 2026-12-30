import { parseFileRoutes } from '../fs-router'
import { createFileFinder } from '../page-paths'

describe('createFileFinder', () => {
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
    // Parameters as `getStaticPaths` returns them, not percent-encoded.
    ['/posts/a b', ['posts/[id].tsx'], 'posts/[id].tsx'],
    ['/posts/é', ['posts/[id].tsx'], 'posts/[id].tsx'],
    // No page.
    ['/posts/1/2', ['posts/[id].tsx'], null],
    ['/typo', ['_layout.tsx', '_404.tsx', 'about.tsx'], null],
    // No page at the address of a folder: its layout alone, also beside a pattern that has a place for it.
    ['/', ['_layout.tsx', '_404.tsx', 'about.tsx'], '_layout.tsx'],
    ['/dash', ['_layout.tsx', 'dash/_layout.tsx', 'dash/[id].tsx'], 'dash/_layout.tsx'],
    ['/dash/', ['dash/_layout.tsx', '[...slug].tsx'], 'dash/_layout.tsx'],
    ['/dash/inner', ['dash/[id].tsx', 'dash/inner/_layout.tsx', 'dash/inner/x.tsx'], 'dash/inner/_layout.tsx'],
    ['/dash/7', ['dash/[id].tsx', 'dash/inner/_layout.tsx', 'dash/inner/x.tsx'], 'dash/[id].tsx'],
    ['/7', ['[team]/_layout.tsx', '[team]/edit.tsx'], '[team]/_layout.tsx'],
    // A route group adds nothing to the address, so two layouts have the same one.
    ['/', ['_layout.tsx', '(shop)/_layout.tsx', '(shop)/about.tsx'], '(shop)/_layout.tsx'],
    ['/', ['_layout.tsx', '(shop)/_layout.tsx', 'index.tsx'], 'index.tsx'],
  ])('%s with %j is served by %s', (path, files, page) => {
    // The scan order is the file system's: it must not matter.
    for (const order of [files, [...files].reverse()]) {
      expect(createFileFinder(parseFileRoutes(order, 'ssg'))(path)?.filePath ?? null).toBe(page)
    }
  })
})
