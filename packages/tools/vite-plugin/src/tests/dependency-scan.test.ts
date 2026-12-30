/**
 * Before the first request a dev server reads the app and bundles the packages that it finds. An app needs no
 * `jsxImportSource` in a `tsconfig.json` for that: a JavaScript app often has no such file.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createLogger, createServer } from 'vite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import pyreon, { type PyreonPluginOptions } from '../index'

let base: string

beforeAll(() => void (base = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-dependency-scan-')))))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const packageJson = (name: string, more: object = {}): string => JSON.stringify({ name, version: '1.0.0', type: 'module', ...more })

/** An app that is JavaScript, with a package of two files. React is not installed. */
const app = (runtime: string): Record<string, string> => ({
  'package.json': packageJson('app', { dependencies: { [runtime]: '*', parts: '*' } }),
  'src/main.jsx': `import { Page } from './page'\nconsole.log(<Page />)\n`,
  'src/page.jsx': `import { one } from 'parts'\nexport const Page = () => <p>{one}</p>\n`,
  'node_modules/parts/package.json': packageJson('parts', { exports: './index.js' }),
  'node_modules/parts/index.js': `export { one } from './one.js'\n`,
  'node_modules/parts/one.js': 'export const one = 1\n',
  [`node_modules/${runtime}/package.json`]: packageJson(runtime, { exports: { './*': './runtime.js' } }),
  [`node_modules/${runtime}/runtime.js`]: 'export const Fragment = 0, jsx = 0, jsxs = 0, jsxDEV = 0\n',
})

const TSCONFIG = { 'tsconfig.json': '{ "compilerOptions": { "jsx": "preserve" }, "include": ["src"] }' }

it.each<[what: string, files: Record<string, string>, options?: PyreonPluginOptions]>([
  ['a JavaScript app', app('@pyreon/core')],
  ['an app whose tsconfig.json has no `jsxImportSource`', { ...app('@pyreon/core'), ...TSCONFIG }],
  ['React code on the compat layer', app('@pyreon/react-compat'), { compat: 'react' }],
])('finds the packages of %s', async (what, files, options) => {
  const root = join(base, what.replaceAll(/\W+/g, '-'))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  const errors: string[] = []
  const optimizeDeps = { entries: ['src/main.jsx'], noDiscovery: false }
  const server = await createServer({
    root,
    configFile: false,
    customLogger: { ...createLogger('silent'), error: (message) => void errors.push(message) },
    optimizeDeps,
    // A server that bundles its packages too, as one for a runtime without Node's loader does.
    environments: { ssr: { optimizeDeps, resolve: { noExternal: true } } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    plugins: [pyreon(options)],
  })
  try {
    for (const { depsOptimizer } of [server.environments.client, server.environments.ssr]) {
      await depsOptimizer?.scanProcessing
      expect(errors).toEqual([])
      const { discovered = {}, optimized = {} } = depsOptimizer?.metadata ?? {}
      expect(Object.keys({ ...discovered, ...optimized })).toContain('parts')
    }
  } finally {
    await server.close()
  }
})
