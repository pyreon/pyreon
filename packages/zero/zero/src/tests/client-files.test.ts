/**
 * What the client build wrote for a module: which scripts and stylesheets load
 * with a chunk, in which order, and at which address.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  type ViteManifest,
  clientStyles,
  clientStylesheets,
  entryKeyOf,
  fileAddress,
  readClientManifest,
  resolveManifestKey,
  staticFiles,
} from '../client-files'

// A simple posix `relative` stand-in for the tests (the real callers pass
// node:path's `relative`). Works for the absolute-under-root shapes used here.
const rel = (from: string, to: string): string =>
  to.startsWith(from + '/') ? to.slice(from.length + 1) : to

describe('staticFiles — STATIC imports only (islands gate)', () => {
  const manifest: ViteManifest = {
    'src/routes/dashboard.tsx': {
      file: 'assets/dashboard-AAA.js',
      src: 'src/routes/dashboard.tsx',
      isDynamicEntry: true,
      imports: ['_shared-BBB.js'],
      // An ISLAND lazy-imported by the route — MUST NOT be preloaded.
      dynamicImports: ['src/components/HeavyIsland.tsx'],
    },
    '_shared-BBB.js': {
      file: 'assets/shared-BBB.js',
      imports: ['_vendor-CCC.js'],
    },
    '_vendor-CCC.js': { file: 'assets/vendor-CCC.js' },
    'src/components/HeavyIsland.tsx': {
      file: 'assets/HeavyIsland-DDD.js',
      isDynamicEntry: true,
    },
  }

  it('follows static imports transitively', () => {
    const files = staticFiles(manifest, ['src/routes/dashboard.tsx']).js
    expect(files.sort()).toEqual([
      'assets/dashboard-AAA.js',
      'assets/shared-BBB.js',
      'assets/vendor-CCC.js',
    ])
  })

  it('NEVER follows dynamicImports — the island chunk is absent', () => {
    const files = staticFiles(manifest, ['src/routes/dashboard.tsx']).js
    expect(files).not.toContain('assets/HeavyIsland-DDD.js')
  })

  it('is cycle-safe (a → b → a)', () => {
    const cyclic: ViteManifest = {
      a: { file: 'a.js', imports: ['b'] },
      b: { file: 'b.js', imports: ['a'] },
    }
    const files = staticFiles(cyclic, ['a']).js
    expect(files.sort()).toEqual(['a.js', 'b.js'])
  })

  it('skips unknown keys without throwing', () => {
    expect(staticFiles(manifest, ['does/not/exist.tsx']).js).toEqual([])
  })
})

describe('staticFiles — stylesheets', () => {
  it("what a chunk imports comes before the chunk's own, and each file once", () => {
    const manifest: ViteManifest = {
      page: { file: 'page.js', css: ['page.css', 'page-2.css'], imports: ['card', 'button'], dynamicImports: ['chart'] },
      card: { file: 'card.js', css: ['card.css'], imports: ['button'] },
      button: { file: 'button.js', css: ['button.css'] },
      chart: { file: 'chart.js', css: ['chart.css'] },
    }
    expect(staticFiles(manifest, ['page']).css).toEqual(['button.css', 'card.css', 'page.css', 'page-2.css'])
    expect(staticFiles(manifest, ['card', 'page']).css).toEqual(['button.css', 'card.css', 'page.css', 'page-2.css'])
  })
})

describe('entryKeyOf', () => {
  it('is index.html, also when a plugin emits an entry of its own before it', () => {
    const own: ViteManifest = { 'src/worker.ts': { file: 'worker.js', isEntry: true }, 'index.html': { file: 'index.js', isEntry: true } }
    expect(entryKeyOf(own)).toBe('index.html')
    expect(entryKeyOf({ 'src/main.ts': { file: 'main.js', isEntry: true } })).toBe('src/main.ts')
    expect(entryKeyOf({ shared: { file: 'shared.js' } })).toBeUndefined()
  })
})

describe('fileAddress', () => {
  it.each([
    ['/', '/assets/a.css'],
    ['/app/', '/app/assets/a.css'],
    ['./', './assets/a.css'],
    ['https://cdn.example.com/x/', 'https://cdn.example.com/x/assets/a.css'],
  ])('under the base %s', (base, address) => {
    expect(fileAddress(base)('assets/a.css')).toBe(address)
  })

  it('asks renderBuiltUrl for a file that a page names, as Vite does for index.html', () => {
    const asked: unknown[] = []
    const address = fileAddress('/app/', (file, about) => {
      asked.push(about)

      return `https://files.example.com/${file}`
    })
    expect(address('assets/a.css')).toBe('https://files.example.com/assets/a.css')
    expect(asked).toEqual([{ type: 'asset', hostId: 'index.html', hostType: 'html', ssr: false }])
  })

  it('keeps the base where renderBuiltUrl has no answer, and is relative where it says so', () => {
    expect(fileAddress('/app/', () => undefined)('a.css')).toBe('/app/a.css')
    expect(fileAddress('/app/', () => ({ relative: false }))('a.css')).toBe('/app/a.css')
    expect(fileAddress('/app/', () => ({ relative: true }))('a.css')).toBe('./a.css')
  })
})

describe('clientStyles', () => {
  const root = '/app'
  const routes = `${root}/src/routes`
  /** `files` are route files; `lazy` is what each of them loads with `lazy()`. */
  const stylesOf = (manifest: ViteManifest, files: string[], nonce?: string, lazy: Record<string, string[]> = {}, everywhere: string[] = []) => {
    const built = clientStylesheets({ manifest, root, address: fileAddress('/'), relativeFn: rel })

    return clientStyles({
      parts: {
        routes: new Map(files.map((file) => [`${routes}/${file}`, (lazy[file] ?? []).map((part) => `${root}/src/${part}`)])),
        everywhere: everywhere.map((part) => `${root}/src/${part}`),
        islands: new Map([
          ['Counter', [`${root}/src/Counter.tsx`]],
          ['Plain', [`${root}/src/Plain.tsx`]],
        ]),
      },
      shared: built.shared,
      stylesheets: (file) => built.of(file) ?? [],
      nonce,
    })
  }
  const manifest: ViteManifest = {
    'index.html': { file: 'index.js', css: ['index.css'], isEntry: true, dynamicImports: ['virtual:zero/routes', 'src/routes/about.tsx'] },
    'virtual:zero/routes': { file: 'routes.js', css: ['layouts.css'], isDynamicEntry: true, imports: ['index.html'] },
    'src/routes/about.tsx': { file: 'about.js', css: ['about.css'], isDynamicEntry: true, imports: ['index.html', 'card'] },
    'src/routes/plain.tsx': { file: 'plain.js', isDynamicEntry: true, imports: ['index.html'] },
    card: { file: 'card.js', css: ['card.css'] },
  }

  it('has the stylesheets of each route, without those that index.html links', () => {
    expect(stylesOf(manifest, ['_layout.tsx', 'about.tsx', 'plain.tsx'])).toEqual({
      shared: ['/layouts.css'],
      routes: { [`${routes}/about.tsx`]: ['/card.css', '/about.css'] },
    })
  })

  it('has the stylesheets of what the layouts and each route load with `lazy()`, and those of each island', () => {
    const withParts: ViteManifest = {
      ...manifest,
      'src/Counter.tsx': { file: 'counter.js', css: ['counter.css'], isDynamicEntry: true, imports: ['card'] },
      'src/Footer.tsx': { file: 'footer.js', css: ['footer.css'], isDynamicEntry: true },
    }
    const lazy = { 'about.tsx': ['Counter.tsx'], 'plain.tsx': ['Counter.tsx'] }
    expect(stylesOf(withParts, ['about.tsx', 'plain.tsx'], undefined, lazy, ['Footer.tsx'])).toEqual({
      shared: ['/layouts.css'],
      routes: { [`${routes}/about.tsx`]: ['/card.css', '/about.css'] },
      lazy: {
        shared: ['/footer.css'],
        routes: {
          [`${routes}/about.tsx`]: ['/card.css', '/counter.css'],
          [`${routes}/plain.tsx`]: ['/card.css', '/counter.css'],
        },
      },
      islands: { Counter: ['/card.css', '/counter.css'] },
    })
  })

  it('asks the build of the browser first for the parts of an island, also when that has nothing to add', () => {
    const built = clientStylesheets({
      manifest: {
        ...manifest,
        'src/Counter.tsx': { file: 'counter.js', css: ['index.css'], isDynamicEntry: true },
        'src/Map.tsx': { file: 'map.js', css: ['map.css'], isDynamicEntry: true },
      },
      root,
      address: fileAddress('/'),
      relativeFn: rel,
    })
    const [counter, map, footer] = ['/app/src/Counter.tsx', '/app/src/Map.tsx', '/app/src/Footer.tsx'] as const
    expect([counter, map, footer].map((file) => built.of(file))).toEqual([[], ['/map.css'], undefined])
    const ofServer = (file: string): string[] => [`/server-${file.split('/').pop()}.css`]
    const styles = clientStyles({
      parts: { routes: new Map(), everywhere: [], islands: new Map([['Counter', [counter]], ['Footer', [footer, map]]]) },
      shared: [],
      stylesheets: ofServer,
      ofIsland: (file) => built.of(file) ?? ofServer(file),
      nonce: undefined,
    })
    expect(styles).toEqual({ islands: { Footer: ['/server-Footer.tsx.css', '/map.css'] } })
  })

  it("carries the nonce of Vite's own links", () => {
    expect(stylesOf(manifest, ['about.tsx'], '%NONCE%')?.nonce).toBe('%NONCE%')
  })

  it('is undefined when index.html links every stylesheet', () => {
    const plain: ViteManifest = {
      'index.html': { file: 'index.js', css: ['index.css'], isEntry: true },
      'src/routes/about.tsx': { file: 'about.js', imports: ['index.html'] },
    }
    expect(stylesOf(plain, ['about.tsx'], '%NONCE%')).toBeUndefined()
    expect(stylesOf({}, ['about.tsx'])).toBeUndefined()
  })
})

describe('readClientManifest', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pyreon-client-manifest-'))
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it("reads the file that `build.manifest` names, and answers undefined without one", async () => {
    await writeFile(join(dir, 'files.json'), '{"index.html":{"file":"index.js"}}')
    expect(await readClientManifest(dir, 'files.json')).toEqual({ 'index.html': { file: 'index.js' } })
    expect(await readClientManifest(dir, true)).toBeUndefined()
    expect(await readClientManifest(dir, false)).toBeUndefined()
  })
})

describe('resolveManifestKey', () => {
  const root = '/abs/project'
  const manifest: ViteManifest = {
    'src/routes/about.tsx': { file: 'assets/about-X.js', src: 'src/routes/about.tsx' },
  }

  it('resolves via root-relative posix path (primary)', () => {
    const key = resolveManifestKey(manifest, '/abs/project/src/routes/about.tsx', root, rel)
    expect(key).toBe('src/routes/about.tsx')
  })

  it('falls back to a longest-suffix match when the key prefix differs', () => {
    const m: ViteManifest = { 'routes/about.tsx': { file: 'assets/about-X.js' } }
    const key = resolveManifestKey(m, '/abs/project/src/routes/about.tsx', root, rel)
    expect(key).toBe('routes/about.tsx')
  })

  it('returns null when no chunk corresponds (→ graceful no preload)', () => {
    const key = resolveManifestKey(manifest, '/abs/project/src/routes/ghost.tsx', root, rel)
    expect(key).toBeNull()
  })

  it('falls back to a `src`-field match when the key differs from the source path', () => {
    const m: ViteManifest = {
      'chunk-XYZ.js': { file: 'assets/about-X.js', src: 'src/routes/about.tsx' },
    }
    const key = resolveManifestKey(m, '/abs/project/src/routes/about.tsx', root, rel)
    expect(key).toBe('chunk-XYZ.js')
  })

  it('handles a relative path starting with `..` (module outside root) via suffix fallback', () => {
    const m: ViteManifest = { 'packages/x/Comp.tsx': { file: 'assets/Comp-X.js' } }
    const dotdotRel = () => '../other/packages/x/Comp.tsx' // exercises the `!rel.startsWith('..')` guard
    const key = resolveManifestKey(m, '/abs/other/packages/x/Comp.tsx', '/abs/project', dotdotRel)
    expect(key).toBe('packages/x/Comp.tsx')
  })
})

