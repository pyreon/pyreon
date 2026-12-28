// A web entry has no native file and nothing imports it, but what it gives the rest of the app counts: a handler that
// `main.ts` sets can send the user away, and `build` and `check` have to know it.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createCompiler } from '@pyreon/native-compiler'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { build, findOtherScripts, findTsxFiles, isWebOnlyEntry } from '../build'
import { check } from '../check'

const compiler = createCompiler({ discovered: FIRST_PARTY_PLUGINS })
const root = mkdtempSync(join(tmpdir(), 'pyreon-native-other-scripts-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

let seq = 0

function project(files: Record<string, string>): string {
  const dir = join(root, `p${seq++}`)
  for (const [name, text] of Object.entries({ 'package.json': '{ "name": "app" }', ...files })) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), text)
  }

  return dir
}

const APP = `import { Text } from '@pyreon/primitives'
import { createRouter, RouterProvider, RouterView } from '@pyreon/router'
import { load } from './bus'
function Home() { return <Text>home</Text> }
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: Home, loader: () => load() }] })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}
`

const BUS = `let expired: (() => void) | undefined
export const onExpired = (f: () => void) => { expired = f }
export async function load() { const r = await fetch('/items'); if (r.status === 401) expired?.(); return r.json() }
`

const entry = (from: string, handler: string): string =>
  `import { mount } from '@pyreon/runtime-dom'\nimport { redirect } from '@pyreon/router'\nimport { onExpired } from '${from}/bus'\nimport { App } from '${from}/App'\n${handler}\nmount(App, document.body)\n`

const LEAVES = "onExpired(() => redirect('/login'))"

/** What `build` compiles of a source tree. */
const compiled = (src: string): string[] => findTsxFiles(src).filter((path) => !isWebOnlyEntry(readFileSync(path, 'utf8')))

describe('the scripts of an app that a build does not compile', () => {
  it('are found in the source tree and beside it', () => {
    const dir = project({
      'src/app/App.tsx': APP,
      'src/app/bus.ts': BUS,
      'src/app/entry-web.tsx': entry('.', ''),
      'src/app/nested/legacy.js': 'export {}\n',
      'src/app/App.test.tsx': entry('.', ''),
      'src/app/bus.test.ts': 'export {}\n',
      'src/app/types.d.ts': 'export {}\n',
      'src/app/data.json': '{}',
      'src/app/App.stories.tsx': entry('.', ''),
      'src/app/__tests__/helper.ts': 'export {}\n',
      'src/app/mocks/api.ts': 'export {}\n',
      'src/app/node_modules/other/main.ts': 'export {}\n',
      'src/app/public/part.ts': 'export {}\n',
      'src/main.ts': entry('./app', ''),
      'client/entry.ts': entry('../src/app', ''),
      'server.ts': 'export {}\n',
      'vite.config.ts': 'export default {}\n',
      'test-setup.ts': 'export {}\n',
      '.storybook/preview.ts': 'export {}\n',
      'scripts/tool.ts': 'export {}\n',
      'dist/main.js': 'export {}\n',
      'packages/other/package.json': '{ "name": "other" }',
      'packages/other/main.ts': 'export {}\n',
    })
    // A link that leads back to the folder it is in.
    symlinkSync(dir, join(dir, 'src', 'self'))
    const src = join(dir, 'src/app')
    expect(findOtherScripts(src, compiled(src)).map((path) => relative(dir, path)).sort()).toEqual(['client/entry.ts', 'server.ts', 'src/app/bus.ts', 'src/app/entry-web.tsx', 'src/app/nested/legacy.js', 'src/app/public/part.ts', 'src/main.ts'])
  })

  it('are those of the source tree when no package.json is above it', () => {
    const dir = join(root, `p${seq++}`)
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'main.ts'), '')
    writeFileSync(join(dir, 'src', 'main.ts'), '')
    expect(findOtherScripts(join(dir, 'src'), [])).toEqual([join(dir, 'src', 'main.ts')])
  })

  for (const [label, name, from] of [['a `.tsx` entry that the build skips', 'src/entry-web.tsx', '.'], ['a `.ts` entry', 'src/main.ts', '.'], ['an entry beside the source tree', 'main.ts', './src'], ['an entry in another folder', 'client/entry.ts', '../src']] as const) {
    it(`count for build and check: ${label}`, () => {
      const files = { 'src/App.tsx': APP, 'src/bus.ts': BUS }
      const bad = project({ ...files, [name]: entry(from, LEAVES) })
      const good = project({ ...files, [name]: entry(from, '') })
      for (const target of ['swift', 'kotlin'] as const) {
        expect(() => build({ source: join(bad, 'src'), out: join(bad, 'out'), target, compiler })).toThrow(/route "\/" `loader` cannot be lowered to iOS\/Android: it can end with `redirect\(\)`/)
        expect(() => build({ source: join(good, 'src'), out: join(good, 'out'), target, compiler })).not.toThrow()
      }
      expect(check({ source: join(bad, 'src'), compiler }).findings.map((one) => one.message).join('\n')).toMatch(/it can end with `redirect\(\)`/)
      expect(check({ source: join(good, 'src'), compiler }).errorCount).toBe(0)
    })
  }

  // An entry of another package is not read, so the build cannot tell whether one sets it.
  it('that set nothing: the build goes on, and says so', () => {
    const dir = project({ 'src/App.tsx': APP, 'src/bus.ts': BUS })
    for (const target of ['swift', 'kotlin'] as const) {
      const { warnings } = build({ source: join(dir, 'src'), out: join(dir, 'out'), target, compiler })
      expect(warnings.map((one) => one.warning).join('\n')).toContain('no file the compiler reads sets it')
    }
  })

  it('that hold a syntax error: the build stops where a route needs them, and names the file', () => {
    const dir = project({ 'src/App.tsx': APP, 'src/bus.ts': BUS, 'src/main.ts': 'const = 1\n' })
    expect(() => build({ source: join(dir, 'src'), out: join(dir, 'out'), target: 'swift', compiler })).toThrow(/main\.ts' cannot be read: it has a syntax error/)
  })
})
