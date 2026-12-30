import { describe, expect, it } from 'vitest'
import { type ViteManifest, fileAddress } from '../client-files'
import {
  computeClientStartPreload,
  computeEntryHrefs,
  computeRoutePreloadHrefs,
  parseExistingModulePreloads,
  renderModulePreloadLinks,
} from '../ssg-modulepreload'

// A simple posix `relative` stand-in for the tests (the real callers pass
// node:path's `relative`). Works for the absolute-under-root shapes used here.
const rel = (from: string, to: string): string =>
  to.startsWith(from + '/') ? to.slice(from.length + 1) : to

describe('computeEntryHrefs — no entry chunk', () => {
  it('returns an empty set when the manifest has no isEntry chunk', () => {
    const m: ViteManifest = { '_shared.js': { file: 'assets/shared.js' } }
    expect(computeEntryHrefs(m, fileAddress('/')).size).toBe(0)
  })
})

describe('computeRoutePreloadHrefs — end to end', () => {
  const root = '/abs/project'
  const manifest: ViteManifest = {
    'src/routes/_layout.tsx': {
      file: 'assets/layout-L.js',
      src: 'src/routes/_layout.tsx',
      imports: ['_shared-S.js'],
    },
    'src/routes/posts.tsx': {
      file: 'assets/posts-P.js',
      src: 'src/routes/posts.tsx',
      imports: ['_shared-S.js'],
      dynamicImports: ['src/components/Comments.tsx'], // island — excluded
    },
    '_shared-S.js': { file: 'assets/shared-S.js' },
    'src/components/Comments.tsx': { file: 'assets/Comments-C.js' },
  }

  it('preloads the matched chain (layout + page) static closure, excludes the island', () => {
    const hrefs = computeRoutePreloadHrefs({
      manifest,
      routeModules: ['/abs/project/src/routes/_layout.tsx', '/abs/project/src/routes/posts.tsx'],
      root,
      address: fileAddress('/'),
      alreadyPreloaded: new Set(),
      relativeFn: rel,
    })
    expect(hrefs).toEqual([
      '/assets/layout-L.js',
      '/assets/posts-P.js',
      '/assets/shared-S.js',
    ])
    expect(hrefs).not.toContain('/assets/Comments-C.js') // island stays deferred
  })

  it('subtracts chunks the template entry graph already preloads', () => {
    const hrefs = computeRoutePreloadHrefs({
      manifest,
      routeModules: ['/abs/project/src/routes/posts.tsx'],
      root,
      address: fileAddress('/'),
      alreadyPreloaded: new Set(['/assets/shared-S.js']), // entry already preloads it
      relativeFn: rel,
    })
    expect(hrefs).toEqual(['/assets/posts-P.js'])
  })

  it('applies the deploy base prefix', () => {
    const hrefs = computeRoutePreloadHrefs({
      manifest,
      routeModules: ['/abs/project/src/routes/posts.tsx'],
      root,
      address: fileAddress('/blog/'),
      alreadyPreloaded: new Set(),
      relativeFn: rel,
    })
    expect(hrefs).toContain('/blog/assets/posts-P.js')
    expect(hrefs).toContain('/blog/assets/shared-S.js')
  })

  it('returns [] when no route module resolves (graceful)', () => {
    const hrefs = computeRoutePreloadHrefs({
      manifest,
      routeModules: ['/abs/project/src/routes/ghost.tsx'],
      root,
      address: fileAddress('/'),
      alreadyPreloaded: new Set(),
      relativeFn: rel,
    })
    expect(hrefs).toEqual([])
  })
})

// Mirrors the ACTUAL Vite manifest shape observed from a real ssr-showcase SSG
// build: every route's `imports` includes `index.html` (the entry key), so a
// route's raw static closure pulls in the whole entry graph. The entry-delta
// subtraction must leave only the route's own late-discovered chunk(s), and the
// island (a `dynamicImports` of the route) must never appear.
describe('real-manifest-shape — entry delta + islands gate', () => {
  const root = '/app'
  const manifest: ViteManifest = {
    'index.html': {
      file: 'assets/index-ENTRY.js',
      isEntry: true,
      imports: ['_h-SHARED.js'],
      dynamicImports: ['src/routes/about.ts', 'src/routes/island-demo.tsx'],
    },
    '_h-SHARED.js': { file: 'assets/h-SHARED.js' },
    'src/routes/about.ts': {
      file: 'assets/about-ROUTE.js',
      src: 'src/routes/about.ts',
      isDynamicEntry: true,
      imports: ['index.html', '_h-SHARED.js'], // <- pulls the entry graph
    },
    'src/routes/island-demo.tsx': {
      file: 'assets/island-demo-ROUTE.js',
      src: 'src/routes/island-demo.tsx',
      isDynamicEntry: true,
      imports: ['index.html', '_h-SHARED.js'],
      dynamicImports: ['src/components/IslandProbe.tsx'], // <- the island
    },
    'src/components/IslandProbe.tsx': {
      file: 'assets/IslandProbe-ISLAND.js',
      isDynamicEntry: true,
    },
  }

  const entryHrefs = computeEntryHrefs(manifest, fileAddress('/'))

  it('entry delta leaves ONLY the route chunk (entry + shared subtracted)', () => {
    const hrefs = computeRoutePreloadHrefs({
      manifest,
      routeModules: ['/app/src/routes/about.ts'],
      root,
      address: fileAddress('/'),
      alreadyPreloaded: entryHrefs,
      relativeFn: (f, t) => (t.startsWith(f + '/') ? t.slice(f.length + 1) : t),
    })
    expect(hrefs).toEqual(['/assets/about-ROUTE.js'])
    expect(hrefs).not.toContain('/assets/index-ENTRY.js')
    expect(hrefs).not.toContain('/assets/h-SHARED.js')
  })

  it('island route preloads its own chunk but NEVER the island chunk', () => {
    const hrefs = computeRoutePreloadHrefs({
      manifest,
      routeModules: ['/app/src/routes/island-demo.tsx'],
      root,
      address: fileAddress('/'),
      alreadyPreloaded: entryHrefs,
      relativeFn: (f, t) => (t.startsWith(f + '/') ? t.slice(f.length + 1) : t),
    })
    expect(hrefs).toEqual(['/assets/island-demo-ROUTE.js'])
    expect(hrefs).not.toContain('/assets/IslandProbe-ISLAND.js') // deferred — stays off critical path
  })

  it('computeEntryHrefs captures the entry static closure', () => {
    expect(entryHrefs).toEqual(new Set(['/assets/index-ENTRY.js', '/assets/h-SHARED.js']))
  })
})

describe('parseExistingModulePreloads', () => {
  it('extracts every modulepreload href from the template', () => {
    const html = `<head>
      <link rel="modulepreload" href="/assets/index-E.js" crossorigin>
      <link rel="stylesheet" href="/assets/style-S.css">
      <link rel='modulepreload' href='/assets/vendor-V.js'>
    </head>`
    const set = parseExistingModulePreloads(html)
    expect(set.has('/assets/index-E.js')).toBe(true)
    expect(set.has('/assets/vendor-V.js')).toBe(true)
    expect(set.has('/assets/style-S.css')).toBe(false) // stylesheet, not modulepreload
    expect(set.size).toBe(2)
  })

  it('returns an empty set when there are none', () => {
    expect(parseExistingModulePreloads('<head></head>').size).toBe(0)
  })
})

describe('renderModulePreloadLinks', () => {
  it('renders crossorigin modulepreload tags', () => {
    expect(renderModulePreloadLinks(['/assets/a.js', '/assets/b.js'])).toBe(
      '<link rel="modulepreload" href="/assets/a.js" crossorigin>\n' +
        '<link rel="modulepreload" href="/assets/b.js" crossorigin>',
    )
  })

  it('renders nothing for an empty list', () => {
    expect(renderModulePreloadLinks([])).toBe('')
  })
})

describe('computeClientStartPreload — the sets a server-rendered page preloads (#4371)', () => {
  const lazyEntryManifest: ViteManifest = {
    'index.html': {
      file: 'assets/index-E.js',
      isEntry: true,
      imports: ['_shared-S.js'],
      dynamicImports: ['../../virtual:zero/routes', 'node_modules/@pyreon/zero/lib/client.js', 'node_modules/@pyreon/zero/lib/_chunks/client-islands-I.js'],
    },
    '_shared-S.js': { file: 'assets/shared-S.js' },
    '../../virtual:zero/routes': { file: 'assets/routes-R.js', isDynamicEntry: true, imports: ['_shared-S.js', '_router-X.js'] },
    'node_modules/@pyreon/zero/lib/client.js': { file: 'assets/client-C.js', isDynamicEntry: true, imports: ['_router-X.js'] },
    '_router-X.js': { file: 'assets/router-X.js' },
    'node_modules/@pyreon/zero/lib/_chunks/client-islands-I.js': { file: 'assets/client-islands-I.js', isDynamicEntry: true, imports: ['_shared-S.js'] },
  }

  it('app: the lazy entry app chunks; islands: the islands runtime; minus the entry graph and the template preloads', () => {
    const template = '<link rel="modulepreload" crossorigin href="/assets/router-X.js">'
    expect(computeClientStartPreload(lazyEntryManifest, template, fileAddress('/'))).toEqual({
      app: ['/assets/client-C.js', '/assets/routes-R.js'],
      islands: ['/assets/client-islands-I.js'],
    })
  })

  it('the islands runtime is found as the islands-runtime group chunk too', () => {
    const grouped: ViteManifest = {
      'index.html': { file: 'assets/index-E.js', isEntry: true, dynamicImports: ['_islands-runtime-G1.js'] },
      '_islands-runtime-G1.js': { file: 'assets/islands-runtime-G1.js' },
    }
    expect(computeClientStartPreload(grouped, '', fileAddress('/')).islands).toEqual(['/assets/islands-runtime-G1.js'])
  })

  it('base-prefixed', () => {
    expect(computeClientStartPreload(lazyEntryManifest, '', fileAddress('/docs/')).app).toContain('/docs/assets/routes-R.js')
  })

  it('a non-lazy entry (startClient) has no app set: its app is in the entry graph already', () => {
    const eager: ViteManifest = {
      'index.html': { file: 'assets/index-E.js', isEntry: true, imports: ['_router-X.js'] },
      '_router-X.js': { file: 'assets/router-X.js' },
    }
    expect(computeClientStartPreload(eager, '', fileAddress('/'))).toEqual({ app: [], islands: [] })
  })
})
