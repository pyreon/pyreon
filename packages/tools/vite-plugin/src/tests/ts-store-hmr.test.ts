/**
 * #5097 — hot reload keeps top-level signals in app `.ts` / `.mts` / `.js` /
 * `.mjs` modules (stores), not only in the files the plugin compiles. Before,
 * the transform returned before the hot-reload pass for every non-JSX module, so
 * `export const count = signal(0)` in `src/stores/app.ts` reset on every edit.
 *
 * The real-browser proof (value kept, importers see one signal) is
 * `e2e/zero-hmr.spec.ts`; this file locks which modules are rewritten.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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

function plugin(command: 'serve' | 'build', opts?: PyreonPluginOptions, at = root): Plugin {
  const p = pyreonPlugin(opts)
  ;(p.config as unknown as ConfigHook)({ root: at }, { command })

  return p
}

function transform(p: Plugin, code: string, id: string) {
  return (p.transform as unknown as TransformHook).call({ warn: () => {}, resolve: async () => null }, code, id)
}

// `.js` / `.mjs` stores carry no TypeScript syntax.
const store = (ext: string) => `import { computed, signal } from '@pyreon/reactivity'

export const count = signal(0)
let items = signal${ext.endsWith('js') ? '' : '<string[]>'}([])
export const double = computed(() => count() * 2)
export const inc = () => count.update((n) => n + 1)
export const API_URL = '/api'
`

const STORE = store('.ts')

describe('dev: top-level signals in app script modules are kept on hot reload', () => {
  for (const ext of ['.ts', '.mts', '.js', '.mjs']) {
    it(`rewrites a ${ext} store's top-level signals and wires dispose + accept`, async () => {
      const id = `${root}/src/stores/app${ext}`
      const out = await transform(plugin('serve'), store(ext), id)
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

  // Review of #5097: the shapes a hand-written store uses.
  it('a typed binding, type arguments and several declarators in one statement', async () => {
    const id = `${root}/src/stores/user.ts`
    const out = await transform(
      plugin('serve'),
      `import { signal, type Signal } from '@pyreon/reactivity'
interface User { name: string }
export const user: Signal<User | null> = signal<User | null>(null), other = signal(1)
let a = 1, b = signal('x')
export const cart = { items: signal<string[]>([]) }
export function make() { const inner = signal(0); return inner }
`,
      id,
    )
    const code = out!.code
    const at = (name: string) => `__hmr_signal(${JSON.stringify(id)}, "${name}", signal, `
    expect(code).toContain(`export const user: Signal<User | null> = ${at('user')}null)`)
    expect(code).toContain(`other = ${at('other')}1)`)
    expect(code).toContain(`let a = 1, b = ${at('b')}'x')`)
    // Not module state of its own: an object's signal, a function's signal.
    expect(code).toContain('export const cart = { items: signal<string[]>([]) }')
    expect(code).toContain('const inner = signal(0)')
  })

  it('a component (.tsx) keeps a typed top-level signal too: one rule for both', async () => {
    const id = `${root}/src/Profile.tsx`
    const out = await transform(
      plugin('serve'),
      `import { signal, type Signal } from '@pyreon/reactivity'
const user: Signal<string | null> = signal<string | null>(null), count = signal(0)
export function Profile() { return <p>{user()} {count()}</p> }
`,
      id,
    )
    expect(out!.code).toContain(`__hmr_signal(${JSON.stringify(id)}, "user", signal, null)`)
    expect(out!.code).toContain(`__hmr_signal(${JSON.stringify(id)}, "count", signal, 0)`)
  })

  it('Vite ids are real paths: a root given through a symlink still matches', async () => {
    const link = `${normalizePath(mkdtempSync(join(tmpdir(), 'pyreon-ts-hmr-link-')))}/app`
    symlinkSync(realpathSync(root), link)
    const realId = `${normalizePath(realpathSync(root))}/src/stores/app.ts`
    expect(await transform(plugin('serve', undefined, link), STORE, realId)).toBeDefined()
  })

  it('a project that itself lives under a directory named tests/ is not excluded; its own tests/ is', async () => {
    const nested = normalizePath(mkdtempSync(join(tmpdir(), 'pyreon-ts-hmr-')))
    const app = `${nested}/tests/my-app`
    mkdirSync(`${app}/src`, { recursive: true })
    expect(await transform(plugin('serve', undefined, app), STORE, `${app}/src/store.ts`)).toBeDefined()
    expect(await transform(plugin('serve', undefined, app), STORE, `${app}/src/tests/store.ts`)).toBeUndefined()
    rmSync(nested, { recursive: true, force: true })
  })

  it('a module that does not parse is served as written, and non-signal declarations are skipped', async () => {
    const p = plugin('serve')
    expect(
      await transform(p, `import { signal } from '@pyreon/reactivity'\nexport const count = signal(0\n`, `${root}/src/broken.ts`),
    ).toBeUndefined()
    const out = await transform(
      p,
      `import { signal } from '@pyreon/reactivity'
const [a] = [signal(0)]
const b = make.signal(1)
const c = computeds()
let d
const e = signal(2)
`,
      `${root}/src/mixed.ts`,
    )
    expect(out!.code).toContain('const [a] = [signal(0)]')
    expect(out!.code).toContain('const b = make.signal(1)')
    expect(out!.code).toContain(`"e", signal, 2)`)
  })

  it('a root that does not exist yet still matches by its spelling', async () => {
    const missing = `${root}/not-created-yet`
    expect(await transform(plugin('serve', undefined, missing), STORE, `${missing}/src/store.ts`)).toBeDefined()
  })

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
