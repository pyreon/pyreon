/**
 * The browser knows the base path of an app, wherever the app sets it: in
 * `zero({ base })`, in its Vite config, or with `vite build --base`, which Vite
 * hands on as `build({ base })`. Real builds and dev servers of a small app;
 * `e2e/ssg-subpath.spec.ts` looks at such an app in Chromium.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer, type InlineConfig } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'
import type { RenderMode, ZeroConfig } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const root = mkdtempSync(join(import.meta.dirname, '.tmp-fixture-browser-base-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

mkdirSync(join(root, 'src/routes'), { recursive: true })
writeFileSync(join(root, 'index.html'), '<!doctype html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>')
writeFileSync(join(root, 'src/routes/index.ts'), "import { h } from '@pyreon/core'\n\nexport default () => h('main', null, 'Home')\n")

writeFileSync(join(root, 'src/entry-client.ts'), `import { routes } from 'virtual:zero/routes'
import { startClient } from '${join(import.meta.dirname, '../../client')}'

document.title = ['route base', __ZERO_BASE__].join(' = ')
startClient({ routes })
`)

writeFileSync(join(root, 'vite.config.mjs'), "export default { base: '/app/' }\n")

interface Bases {
  zero?: string
  /** `build({ base })` and `createServer({ base })`: what the command line gives. */
  inline?: string
  /** The Vite config of the app, which says '/app/'. */
  file?: boolean
}

const config = (mode: RenderMode, { zero, inline, file }: Bases): InlineConfig => ({
  root,
  configFile: file ? join(root, 'vite.config.mjs') : false,
  logLevel: 'error',
  ...(inline === undefined ? {} : { base: inline }),
  plugins: [pyreon(), ...zeroPlugin({ mode, ...(zero === undefined ? {} : { base: zero }) } satisfies ZeroConfig)],
  resolve: { conditions: ['bun'] },
})

const WAYS: [name: string, bases: Bases][] = [
  ['zero({ base })', { zero: '/app/' }],
  ['the Vite config', { file: true }],
  ['the command line', { inline: '/app/' }],
  ['the command line, over the Vite config', { inline: '/app/', file: true }],
  ['zero({ base }), over the command line', { zero: '/app/', inline: '/other/' }],
  ['the command line, without a slash at the end', { inline: '/app' }],
]

describe.each(WAYS)('base in %s', (_name, bases) => {
  it.each(['ssg', 'ssr'] as const)('a build with mode %s compiles it into the client', { timeout: 120_000 }, async (mode) => {
    const outDir = join(root, 'dist')
    await build({ cacheDir: testCacheDir(), ...config(mode, bases), build: { outDir, emptyOutDir: true, minify: false } })
    const files = readdirSync(outDir, { recursive: true }).map(String)
    const code = files.filter((file) => /^(?:client\/)?assets\/.*\.js$/.test(file)).map((file) => readFileSync(join(outDir, file), 'utf8')).join('\n')

    expect(/\["route base", ("[^"]*")\]/.exec(code)?.[1]).toBe('"/app/"')
    // What the browser asks for lies there as well.
    expect(readFileSync(join(outDir, files.includes('server/template.html') ? 'server/template.html' : 'index.html'), 'utf8')).toMatch(/<script [^>]*src="\/app\/assets\//)
  })

  it('the dev server hands it to the browser', { timeout: DEV_SERVER_TEST_TIMEOUT_MS }, async () => {
    const vite = await createServer({ cacheDir: testCacheDir(), ...config('ssr', bases), server: { port: 0, host: '127.0.0.1' } })
    try {
      await vite.listen()
      const { port } = vite.httpServer!.address() as { port: number }
      const constants = await (await devFetch(`http://127.0.0.1:${port}/app/@vite/env`, '/')).text()

      expect(/"__ZERO_BASE__": ("[^"]*")/.exec(constants)?.[1]).toBe('"/app/"')
    } finally {
      await vite.close()
    }
  })
})
