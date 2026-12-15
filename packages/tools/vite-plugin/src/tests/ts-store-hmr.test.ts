/**
 * #5097 — hot reload keeps top-level signals in app `.ts` / `.mts` / `.js` /
 * `.mjs` modules (stores), not only in the files the plugin compiles. Before,
 * the transform returned before `hmrEdits` for every non-JSX module, so
 * `export const count = signal(0)` in `src/stores/app.ts` reset on every edit.
 *
 * The real-browser proof (value kept, importers see one signal) is
 * `e2e/zero-hmr.spec.ts`; this file locks which modules are rewritten.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalizePath } from 'vite'
import type { PyreonPluginOptions } from '../index'
import pyreonPlugin from '../index'

type Plugin = ReturnType<typeof pyreonPlugin>
type ConfigHook = (userConfig: Record<string, unknown>, env: { command: string }) => unknown

type TransformHook = (
  this: { warn: (msg: string) => void; resolve: () => Promise<null> },
  code: string,
  id: string,
) => Promise<{ code: string; map: unknown } | undefined>

// An app root of its own: only files inside the Vite root are rewritten.
const root = normalizePath(mkdtempSync(join(tmpdir(), 'pyreon-ts-hmr-')))
mkdirSync(join(root, 'src/stores'), { recursive: true })
writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'my-app' }))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function plugin(command: 'serve' | 'build', opts?: PyreonPluginOptions): Plugin {
  const p = pyreonPlugin(opts)
  ;(p.config as unknown as ConfigHook)({ root }, { command })

  return p
}

function transform(p: Plugin, code: string, id: string) {
  return (p.transform as unknown as TransformHook).call({ warn: () => {}, resolve: async () => null }, code, id)
}

const STORE = `import { computed, signal } from '@pyreon/reactivity'

export const count = signal(0)
let items = signal<string[]>([])
export const double = computed(() => count() * 2)
export const inc = () => count.update((n) => n + 1)
export const API_URL = '/api'
`

describe('dev: top-level signals in app script modules are kept on hot reload', () => {
  for (const ext of ['.ts', '.mts', '.js', '.mjs']) {
    it(`rewrites a ${ext} store's top-level signals and wires dispose + accept`, async () => {
      const id = `${root}/src/stores/app${ext}`
      const out = await transform(plugin('serve'), STORE, id)
      expect(out).toBeDefined()
      const code = out!.code
      expect(code).toContain(`export const count = __hmr_signal(${JSON.stringify(id)}, "count", signal, 0)`)
      expect(code).toContain(`let items = __hmr_signal(${JSON.stringify(id)}, "items", signal, [])`)
      // computed is recomputed; nothing to keep.
      expect(code).toContain('export const double = computed(')
      expect(code).toContain(`import.meta.hot.dispose(() => __hmr_dispose(${JSON.stringify(id)}))`)
      // Self-accept so the dispose runs, then invalidate so importers re-execute
      // against the new module (one signal identity for every importer).
      expect(code).toContain('import.meta.hot.accept(')
      expect(code).toContain('import.meta.hot.invalidate()')
      expect(out!.map).toBeTruthy()
    })
  }

  it('production builds are untouched', async () => {
    expect(await transform(plugin('build'), STORE, `${root}/src/stores/app.ts`)).toBeUndefined()
  })

  it('a module without a top-level signal is untouched (constants and component-like exports included)', async () => {
    const p = plugin('serve')
    const id = `${root}/src/util.ts`
    expect(await transform(p, `export const API_URL = '/api'\nexport const Button = 1\n`, id)).toBeUndefined()
    const nested = `import { signal } from '@pyreon/reactivity'
export function makeCounter() {
  const count = signal(0)
  return count
}
`
    expect(await transform(p, nested, id)).toBeUndefined()
  })

  it('a signal from another library, or a renamed import, is not rewritten', async () => {
    const p = plugin('serve')
    const id = `${root}/src/stores/other.ts`
    expect(
      await transform(p, `import { signal } from '@preact/signals-core'\nexport const count = signal(0)\n`, id),
    ).toBeUndefined()
    expect(
      await transform(p, `import { signal as s } from '@pyreon/reactivity'\nconst signal = (v: number) => v\nexport const count = signal(0)\n`, id),
    ).toBeUndefined()
  })

  it('dependencies, tests, config files, declaration files and files outside the root are untouched', async () => {
    const p = plugin('serve')
    for (const id of [
      `${root}/node_modules/some-lib/store.js`,
      `${root}/src/stores/app.test.ts`,
      `${root}/src/stores/app.spec.mts`,
      `${root}/src/tests/fixture.ts`,
      `${root}/src/__tests__/fixture.ts`,
      `${root}/vite.config.ts`,
      `${root}/src/env.d.ts`,
      '/somewhere/else/store.ts',
    ]) {
      expect(await transform(p, STORE, id), id).toBeUndefined()
    }
  })

  it('compat mode is untouched', async () => {
    for (const compat of ['react', 'vue'] as const) {
      expect(await transform(plugin('serve', { compat }), STORE, `${root}/src/stores/app.ts`)).toBeUndefined()
    }
  })
})
