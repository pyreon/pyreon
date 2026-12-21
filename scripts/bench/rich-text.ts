/**
 * @pyreon/rich-text vs @tiptap/react: bundle bytes (no timing).
 *
 * `@pyreon/rich-text` and `@tiptap/react` BOTH wrap the same TipTap/ProseMirror engine, so two questions:
 *
 *   1. Wrapper only: the shared engine (`@tiptap/*`, `prosemirror-*`) AND the base framework (`@pyreon/*` /
 *      `react*`) are externalized; what is left is each library's binding code. The TipTap row covers the same surface
 *      as Pyreon's wrapper (create an editor, mount it: `useEditor` + `EditorContent`). `BubbleMenu` / `FloatingMenu`
 *      (TipTap 3 exports them from `@tiptap/react/menus`, not the root) have no Pyreon counterpart and are a separate,
 *      labelled row.
 *
 *   2. Bytes to an EDITABLE StarterKit editor: a small app that mounts one editor with StarterKit, the engine bundled,
 *      the base framework externalized (the app already ships it), code splitting on. Two numbers per row:
 *       - first load: the entry chunk, what the page downloads before anything runs;
 *       - total to editable: every chunk that has to arrive before the user can type (entry + lazy chunks), each
 *         gzipped on its own as it travels.
 *      Pyreon lazy-imports `@tiptap/core` and `@tiptap/starter-kit` on mount, so its first load is small and its total
 *      includes the engine. A React app gets the same split with `React.lazy`, so TipTap is measured both ways: imported
 *      eagerly, and behind `React.lazy(() => import('./editor'))`. Compare totals with totals; compare first loads only
 *      between rows that split the same way. (The 2026-12 fairness audit found the old "initial load" row compared
 *      Pyreon's entry chunk, engine excluded, with TipTap's whole engine.)
 *
 * All measurements: esbuild ESM + minify + tree-shake, gzip -9, NODE_ENV folded to production. `@tiptap/react` is
 * measured only when installed (a bench-only devDep); when absent, its rows are skipped with a note.
 *
 * Usage: bun scripts/bench/rich-text.ts [--json]
 */

import { execSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { gzipSync } from 'node:zlib'
import * as esbuild from 'esbuild'

// Pyreon package indexes `import { name, version } from '../package.json'` to
// derive the registerSingleton diagnostic — but the package `exports` map
// doesn't list `./package.json`, so esbuild's exports enforcement rejects it.
// (The real rolldown build inlines those two string literals.) This plugin
// resolves any `package.json` import to the real file, bypassing the map — so
// the bench measures the actual index (registerSingleton included).
const packageJsonPlugin: esbuild.Plugin = {
  name: 'resolve-package-json',
  setup(build) {
    build.onResolve({ filter: /(^|\/)package\.json$/ }, (args) => {
      if (args.kind === 'entry-point') return null
      const abs = resolve(dirname(args.importer), args.path)
      return { path: abs, namespace: 'pyreon-pkg-json' }
    })
    build.onLoad({ filter: /.*/, namespace: 'pyreon-pkg-json' }, (args) => ({
      contents: readFileSync(args.path, 'utf8'),
      loader: 'json',
    }))
  },
}

const ROOT = resolve(import.meta.dir, '../..')
const JSON_MODE = process.argv.includes('--json')

// The shared TipTap/ProseMirror engine + inline document deps. Externalizing
// these isolates each WRAPPER from the engine both libraries share. Note the
// NON-react TipTap packages only — `@tiptap/react` IS the wrapper under test,
// so it must NOT be externalized when measuring it.
const ENGINE = [
  '@tiptap/core',
  '@tiptap/pm',
  '@tiptap/pm/*',
  '@tiptap/starter-kit',
  '@tiptap/extension-*',
  'prosemirror-*',
  'orderedmap',
  'rope-sequence',
  'crelt',
  'w3c-keyname',
]
const PYREON_BASE = ['@pyreon/*']
const REACT_BASE = ['react', 'react-dom', 'react/*', 'react-dom/*']

interface Measure {
  label: string
  /** Entry chunk, gzipped (the whole bundle when nothing is split off). */
  gzipped: number
  /** Entry chunk, raw. */
  raw: number
  /** Every output chunk, each gzipped on its own, summed (split builds only). */
  totalGzipped?: number
  /** Every output chunk, raw, summed (split builds only). */
  totalRaw?: number
  /** Number of output chunks (split builds only). */
  chunks?: number
  skipped?: string
}

function has(pkg: string): boolean {
  try {
    execSync(`node -e "require.resolve('${pkg}')"`, { cwd: ROOT, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/**
 * Bundle `files` (the first key is the entry) and measure gzipped size. With `split`, build with code splitting and
 * report the entry chunk AND the sum over every chunk: a dynamic `import()` becomes a lazy chunk, a static import stays
 * in the entry.
 */
async function measure(
  label: string,
  files: Record<string, string>,
  external: string[],
  split = false,
): Promise<Measure> {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-rt-bench-'))
  const names = Object.keys(files)
  const entry = join(dir, names[0] as string)
  const outdir = join(dir, 'out')
  try {
    for (const name of names) writeFileSync(join(dir, name), files[name] as string)
    await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      outdir,
      splitting: split,
      minify: true,
      treeShaking: true,
      external: ['node:*', 'bun:*', ...external],
      conditions: ['bun'],
      define: { 'process.env.NODE_ENV': '"production"' },
      absWorkingDir: ROOT,
      // The temp entry lives outside the repo; let bare imports resolve against the workspace: the root node_modules
      // (@tiptap/react, react) and the rich-text package's own (@tiptap/core, @tiptap/starter-kit, the same store
      // copies @tiptap/react resolves).
      nodePaths: [
        resolve(ROOT, 'node_modules'),
        resolve(ROOT, 'packages/fundamentals/rich-text/node_modules'),
      ],
      plugins: [packageJsonPlugin],
      logLevel: 'silent',
    })
    // The entry output keeps the entry basename; lazy chunks get hashed `chunk-*.js` names.
    const entryOut = readFileSync(join(outdir, (names[0] as string).replace(/\.[jt]sx?$/, '.js')))
    const m: Measure = {
      label,
      raw: entryOut.length,
      gzipped: gzipSync(entryOut, { level: 9 }).length,
    }
    if (split) {
      const outs = readdirSync(outdir).filter((f) => f.endsWith('.js'))
      m.chunks = outs.length
      m.totalRaw = 0
      m.totalGzipped = 0
      for (const f of outs) {
        const b = readFileSync(join(outdir, f))
        m.totalRaw += b.length
        m.totalGzipped += gzipSync(b, { level: 9 }).length
      }
    }
    return m
  } catch (err) {
    return { label, raw: 0, gzipped: 0, skipped: err instanceof Error ? err.message : String(err) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const RT = resolve(ROOT, 'packages/fundamentals/rich-text/src/index.ts')
const tiptapReact = has('@tiptap/react')
const notInstalled = (label: string): Measure => ({
  label,
  raw: 0,
  gzipped: 0,
  skipped: 'not installed',
})

const rows: Measure[] = []

// Axis 1 — wrapper-only glue (engine + base framework externalized).
rows.push(
  await measure(
    '@pyreon/rich-text  (wrapper only)',
    { 'entry.js': `export * from ${JSON.stringify(RT)}` },
    [...ENGINE, ...PYREON_BASE],
  ),
)
if (tiptapReact) {
  rows.push(
    await measure(
      '@tiptap/react      (wrapper only: useEditor + EditorContent)',
      { 'entry.js': `export { useEditor, EditorContent } from '@tiptap/react'` },
      [...ENGINE, ...REACT_BASE],
    ),
  )
  rows.push(
    await measure(
      '@tiptap/react      (wrapper + menus, no Pyreon counterpart)',
      {
        'entry.js': `export { useEditor, EditorContent } from '@tiptap/react'\nexport { BubbleMenu, FloatingMenu } from '@tiptap/react/menus'`,
      },
      [...ENGINE, ...REACT_BASE],
    ),
  )
} else {
  rows.push(notInstalled('@tiptap/react      (wrapper only: useEditor + EditorContent)'))
  rows.push(notInstalled('@tiptap/react      (wrapper + menus, no Pyreon counterpart)'))
}

// Axis 2 — bytes to an editable StarterKit editor (engine bundled, base framework external, splitting on).
const pyreonApp = `import { h } from '@pyreon/core'
import { RichText, createRichTextEditor } from ${JSON.stringify(RT)}
// StarterKit is on by default; the wrapper imports @tiptap/core and @tiptap/starter-kit on mount.
export function App() {
  const editor = createRichTextEditor({})
  return h(RichText, { instance: editor })
}
`
const tiptapEditor = `import { createElement as h } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'
export default function Editor() {
  const editor = useEditor({ extensions: [StarterKit], immediatelyRender: false })
  return h(EditorContent, { editor })
}
`
const tiptapLazyApp = `import { createElement as h, lazy, Suspense } from 'react'
const Editor = lazy(() => import('./editor.js'))
export function App() {
  return h(Suspense, { fallback: null }, h(Editor))
}
`
rows.push(
  await measure(
    '@pyreon/rich-text  (StarterKit editor, engine lazy by default)',
    { 'entry.js': pyreonApp },
    [...PYREON_BASE],
    true,
  ),
)
if (tiptapReact) {
  rows.push(
    await measure(
      '@tiptap/react      (StarterKit editor, imported eagerly)',
      { 'entry.js': tiptapEditor },
      [...REACT_BASE],
      true,
    ),
  )
  rows.push(
    await measure(
      '@tiptap/react      (StarterKit editor behind React.lazy)',
      { 'entry.js': tiptapLazyApp, 'editor.js': tiptapEditor },
      [...REACT_BASE],
      true,
    ),
  )
} else {
  rows.push(notInstalled('@tiptap/react      (StarterKit editor, imported eagerly)'))
  rows.push(notInstalled('@tiptap/react      (StarterKit editor behind React.lazy)'))
}

function fmt(b: number): string {
  return b < 1024 ? `${b}B` : `${(b / 1024).toFixed(1)}KB`
}

if (JSON_MODE) {
  console.log(
    JSON.stringify(
      {
        timestamp: new Date().toISOString(),
        tiptapReactInstalled: tiptapReact,
        rows: rows.map((r) => ({
          label: r.label.trim(),
          entryGzipped: r.gzipped,
          entryRaw: r.raw,
          totalGzipped: r.totalGzipped,
          totalRaw: r.totalRaw,
          chunks: r.chunks,
          skipped: r.skipped,
        })),
      },
      null,
      2,
    ),
  )
} else {
  console.log('\n@pyreon/rich-text vs @tiptap/react — bundle bytes (gzip -9, NODE_ENV=production)')
  console.log('='.repeat(100))
  console.log(
    `${'row'.padEnd(64)} ${'first load'.padStart(11)} ${'total to editable'.padStart(19)}`,
  )
  for (const r of rows) {
    if (r.skipped) {
      console.log(`${r.label.padEnd(64)} (${r.skipped})`)
    } else if (r.totalGzipped !== undefined) {
      console.log(
        `${r.label.padEnd(64)} ${`${fmt(r.gzipped)} gz`.padStart(11)} ${`${fmt(r.totalGzipped)} gz`.padStart(12)} (${r.chunks} chunk${r.chunks === 1 ? '' : 's'})`,
      )
    } else {
      console.log(
        `${r.label.padEnd(64)} ${`${fmt(r.gzipped)} gz`.padStart(11)} ${'(wrapper only)'.padStart(19)}`,
      )
    }
  }
  console.log('-'.repeat(100))
  console.log('Wrapper rows isolate the binding code (engine and framework external).')
  console.log(
    'Editor rows: "first load" is the entry chunk; "total to editable" sums every chunk (each gzipped) the user',
  )
  console.log(
    'downloads before typing. Compare totals with totals; first loads only between rows that split the same way.',
  )
  console.log(
    'A total sums EVERY output chunk, so it can include a chunk that only an option this app does not use loads',
  )
  console.log(
    '(Pyreon: the placeholder path). Each chunk is gzipped on its own, so more chunks cost some compression.',
  )
  if (!tiptapReact) {
    console.log('\n@tiptap/react not installed — add it as a bench devDep for the comparison:')
    console.log('  bun add -D @tiptap/react react react-dom')
  }
}
