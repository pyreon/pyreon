/**
 * What a route change costs, as a COUNT: the function calls of one navigation in a production bundle of this source, with
 * the views in happy-dom. Times differ from run to run and from machine to machine, and a count does not.
 *
 * Counted in a Node process of its own: V8 counts for a whole process, and here it does so for the coverage already.
 *
 * Above a limit? The message lists what is called most. When a change needs those calls, raise the limit in the same
 * commit and say what they are for. Far below it: lower it, so the gain stays.
 */
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { build, type Plugin } from 'esbuild'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))

/** The pages, and the ways between them: there and back. */
const APP = `
import { h } from '@pyreon/core'
import { createRouter, RouterProvider, RouterView, useLoaderData } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'

const page = (name) => () => h('section', { 'data-view': name }, h('h1', null, name))
const layout = () => h('main', null, h(RouterView, {}))
const withData = () => { const data = useLoaderData(); return h('section', { 'data-view': 'data' }, () => data()) }

export const ways = {
  simple: [['/home', 'home'], ['/detail', 'detail']],
  layout: [['/in/a', 'a'], ['/in/b', 'b']],
  loader: [['/home', 'home'], ['/data', 'data']],
  guard: [['/home', 'home'], ['/guarded', 'guarded']],
  global: [['/home', 'home'], ['/detail', 'detail']],
}

export function start(el) {
  const router = createRouter({
    mode: 'history',
    routes: [
      { path: '/home', component: page('home') },
      { path: '/detail', component: page('detail') },
      { path: '/guarded', component: page('guarded'), beforeEnter: () => true },
      { path: '/in', component: layout, children: [{ path: 'a', component: page('a') }, { path: 'b', component: page('b') }] },
      { path: '/data', component: withData, loader: async () => 'data' },
    ],
  })
  mount(h(RouterProvider, { router }, h(RouterView, {})), el)

  return router
}
`

/** The name and version of a package, which its source imports by name. esbuild knows only the default export of a JSON file. */
const packageFiles: Plugin = {
  name: 'package-files',
  setup: ({ onLoad }) =>
    onLoad({ filter: /package\.json$/ }, async ({ path }) => {
      const { name, version } = JSON.parse(await readFile(path, 'utf8')) as Record<string, string>

      return { contents: `export const name = ${JSON.stringify(name)}, version = ${JSON.stringify(version)}` }
    }),
}

/** Runs in the other process: every way a few times, and then the calls of more round trips, for one navigation. */
const COUNT = `
import { Session } from 'node:inspector/promises'
import { Window } from HAPPY_DOM

const window = new Window({ url: 'http://localhost/home' })
for (const key of Object.getOwnPropertyNames(window)) if (!(key in globalThis)) Object.defineProperty(globalThis, key, { get: () => window[key], configurable: true })

const { start, ways } = await import(BUNDLE)
const el = document.createElement('div')
document.body.append(el)
const router = start(el)
await router.isReady()
const session = new Session()
session.connect()
await session.post('Profiler.enable')
const ROUNDS = 20
const counts = {}
for (const [name, way] of Object.entries(ways)) {
  const goThereAndBack = async () => {
    for (const [path, view] of way) {
      const end = await router.push(path)
      const shown = el.querySelector('[data-view]')?.getAttribute('data-view')
      if (end !== 'committed' || shown !== view) throw new Error(name + ' ' + path + ': ' + end + ', shows ' + shown)
    }
  }
  if (name === 'global') router.beforeEach(() => true)
  for (let i = 0; i < 5; i++) await goThereAndBack()
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false })
  await session.post('Profiler.takePreciseCoverage')
  for (let i = 0; i < ROUNDS; i++) await goThereAndBack()
  const { result } = await session.post('Profiler.takePreciseCoverage')
  await session.post('Profiler.stopPreciseCoverage')
  const byName = {}
  for (const { functionName, ranges } of result.find(({ url }) => url === BUNDLE).functions) {
    byName[functionName || '(no name)'] = (byName[functionName || '(no name)'] ?? 0) + ranges[0].count / (ROUNDS * way.length)
  }
  counts[name] = byName
}
console.log(JSON.stringify(counts))
process.exit(0)
`

describe('the calls of one route change', () => {
  let folder: string
  let counts: Record<string, Record<string, number>>

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'pyreon-navigation-calls-'))
    const bundle = join(folder, 'app.mjs')
    await build({
      stdin: { contents: APP, resolveDir: HERE, loader: 'js' },
      bundle: true,
      outfile: bundle,
      format: 'esm',
      platform: 'browser',
      conditions: ['bun'],
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [packageFiles],
    })
    const happyDom = pathToFileURL(createRequire(import.meta.url).resolve('happy-dom')).href
    await writeFile(join(folder, 'count.mjs'), COUNT.replace('HAPPY_DOM', JSON.stringify(happyDom)).replaceAll('BUNDLE', JSON.stringify(pathToFileURL(bundle).href)))
    const { stdout } = await promisify(execFile)('node', [join(folder, 'count.mjs')])
    counts = JSON.parse(stdout) as typeof counts
  }, 60_000)

  afterAll(() => rm(folder, { recursive: true, force: true }))

  // Ten more than it was when this was written. Before: 434, 552, 549, 439 and 473.
  test.each([
    ['from one simple page to another', 'simple', 420],
    ['from one page of a layout to another', 'layout', 521],
    ['to a page with a loader, and back', 'loader', 535],
    ['to a page with a guard of its own, and back', 'guard', 431],
    ['with one global guard', 'global', 469],
  ])('%s', (_way, name, limit) => {
    const byName = Object.entries(counts[name]!).sort(([, a], [, b]) => b - a)
    const calls = Math.round(byName.reduce((sum, [, count]) => sum + count, 0))
    const most = byName.slice(0, 40).map(([fn, count]) => `${fn} ${count}`)
    // Not nothing: the page has changed, and the calls of it are in the count.
    expect(byName.some(([fn, count]) => fn === 'commitNavigation' && count === 1)).toBe(true)
    expect(calls, `calls of one navigation, most of them: ${most.join(', ')}`).toBeLessThanOrEqual(limit)
  })

  test('nobody can be asked: nobody works out who leaves, and there is no walk', () => {
    for (const name of ['simple', 'layout', 'loader']) {
      expect([name, counts[name]!.leftBy ?? 0, counts[name]!.stepsOf ?? 0, counts[name]!.runSteps ?? 0]).toEqual([name, 0, 0, 0])
    }
  })
})
