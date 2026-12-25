// @vitest-environment happy-dom
/**
 * Imports that are only there for their effect, in a production build.
 *
 * `import '@pyreon/runtime-dom/sanitizer'` binds no name. A bundler drops it
 * when the package says that its files have no side effects, so the app is
 * complete in dev and broken once it is built. Only a build that is run shows
 * it: each app here goes through a real `vite build` with the plugin. The
 * plugin compiles each page a second time as the dev server does.
 *
 * Lib-needing, like `plain-build.test.ts`: `@pyreon/*` comes from `lib/`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, type Plugin } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pyreonPlugin from '../index'

const PKGS = join(import.meta.dirname, '../../../..')
const LIBS = { 'core|runtime-dom|reactivity': 'core', code: 'fundamentals' }

const ALIASES = Object.entries(LIBS).flatMap(([names, group]) => [
  { find: new RegExp(`^@pyreon/(${names})$`), replacement: join(PKGS, group, '$1/lib/index.js') },
  {
    find: new RegExp(`^@pyreon/(${names})/([a-z-]+)$`),
    replacement: join(PKGS, group, '$1/lib/$2.js'),
  },
])

let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pyreon-side-effect-imports-'))
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

/** The plugin, compiling as it does in the dev server. */
function asInDev(plugin: Plugin): Plugin {
  const config = plugin.config as (user: object, env: object) => null

  return { ...plugin, config: (user) => config(user, { command: 'serve' }) }
}

/** Build a module as an app would and load what comes out. */
async function buildAndLoad(
  name: string,
  code: string,
  plugin: Plugin = pyreonPlugin(),
): Promise<Record<string, unknown>> {
  const root = join(dir, name)
  const entry = join(root, 'src/app.tsx')
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(entry, code)
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: ALIASES },
    plugins: [plugin],
    build: {
      outDir: join(root, 'out'),
      minify: false,
      lib: { entry, formats: ['cjs'], fileName: () => 'app.cjs' },
    },
  })

  return createRequire(import.meta.url)(join(root, 'out/app.cjs'))
}

const DIRTY =
  '<b title="t" onclick="steal()">bold</b><object>no</object><a href="javascript:steal()">go</a>'

const CLEAN = '<b title="t">bold</b>no<a>go</a>'

const PAGE = `import { mount } from '@pyreon/runtime-dom'
import { signal } from '@pyreon/reactivity'
const html = signal(${JSON.stringify(DIRTY)})
export const setHtml = (next) => html.set(next)
export const start = (root) => mount(<App />, root)
`

describe.each(['production', 'dev'])('the innerHTML prop, compiled for %s', (mode) => {
  it.each<[string, string]>([
    [
      'an element behind an apostrophe in the text',
      `const App = () => <main><h1>Don't</h1><p class="out" innerHTML={html()} /></main>`,
    ],
    [
      'an element behind a URL in the text',
      'const App = () => <main>See https://pyreon.dev <p class="out" innerHTML={html()} /></main>',
    ],
    [
      'the rows of a map under a condition',
      'const on = signal(true)\nconst App = () => <main>{() => (on() ? [1].map((id) => <p class="out" key={id} innerHTML={html()} />) : null)}</main>',
    ],
    ['an element', 'const App = () => <main><p class="out" innerHTML={html()} /></main>'],
    [
      'a spread object',
      'const App = () => <main><p class="out" {...{ innerHTML: () => html() }} /></main>',
    ],
    [
      'a component that hands on its props',
      'const Raw = (props) => <p class="out" {...props}></p>\nconst App = () => <main><Raw innerHTML={html()} /></main>',
    ],
  ])('cleans what it writes, through %s', async (name, app) => {
    const plugin = mode === 'dev' ? asInDev(pyreonPlugin()) : pyreonPlugin()
    const page = await buildAndLoad(`${name.replaceAll(' ', '-')}-${mode}`, PAGE + app, plugin)
    const root = document.createElement('div')
    // A browser that has `setHTML` cleans the value itself and needs no import.
    expect('setHTML' in root).toBe(false)
    ;(page.start as (el: Element) => void)(root)
    expect(root.querySelector('.out')?.innerHTML).toBe(CLEAN)
    ;(page.setHtml as (html: string) => void)('<u onclick="steal()">new</u>')
    expect(root.querySelector('.out')?.innerHTML).toBe('<u>new</u>')
  })
})

describe('@pyreon/code/languages-all in a production build', () => {
  it('registers its languages', async () => {
    const app = await buildAndLoad(
      'languages',
      `import { getAvailableLanguages } from '@pyreon/code'
import '@pyreon/code/languages-all'
export const languages = getAvailableLanguages()`,
    )
    expect(app.languages).toEqual(
      expect.arrayContaining(['typescript', 'json', 'python', 'rust', 'shell']),
    )
  })
})
