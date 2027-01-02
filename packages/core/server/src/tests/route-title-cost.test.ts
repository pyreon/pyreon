/**
 * What the titles of routes cost a navigation: nothing in an app where no route has one, one question where nobody has a
 * head, and no more than the title itself where somebody has. Counted in function calls, not in time: the same app is built with and without them (the flag
 * `__PYREON_ROUTER_TITLES__`), and V8 counts the calls. It counts in a thread of its own, because a coverage run counts here.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import { build } from 'esbuild'
import { beforeAll, describe, expect, it } from 'vitest'

const PACKAGE = resolve(import.meta.dirname, '../..')

/** Every app goes between two pages, at the root and in a layout. */
const APP = `
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { createRouter, RouterProvider, RouterView } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'

const page = (name) => () => h('p', null, name)
const Layout = () => h('main', null, h(RouterView, null))
const Root = () => {
  useHead({ titleTemplate: '%s | Site', htmlAttrs: { lang: 'en' } })
  return h(RouterView, null)
}

export function start(el, { hasTitles, hasHead }) {
  const route = (path, component, children) => ({ path, component, children, ...(hasTitles && { meta: { title: path } }) })
  const routes = [route('/a', page('a')), route('/b', page('b')), route('/in', Layout, [route('a', page('in a')), route('b', page('in b'))])]
  const router = createRouter({ routes, mode: 'history' })
  return { router, stop: mount(h(RouterProvider, { router }, h(hasHead ? Root : RouterView, null)), el) }
}
`

const COUNTER = `
const { workerData, parentPort } = require('node:worker_threads')
const { Session } = require('node:inspector/promises')
const { runInThisContext } = require('node:vm')
;(async () => {
  const { Window } = await import('happy-dom')
  const win = new Window({ url: 'http://localhost/a' })
  for (const key of ['document', 'history', 'location', 'Node', 'Element', 'HTMLElement', 'Text', 'Comment', 'DocumentFragment', 'Event', 'CustomEvent', 'MutationObserver', 'sessionStorage', 'addEventListener', 'removeEventListener', 'scrollTo'])
    Object.defineProperty(globalThis, key, { value: /^(add|remove|scroll)/.test(key) ? win[key].bind(win) : win[key], configurable: true })
  globalThis.window = win
  const { start } = runInThisContext(workerData.code + ';app', { filename: 'app.js' })
  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  const counts = {}
  for (const [name, options] of Object.entries(workerData.apps)) {
    win.history.replaceState(null, '', '/a')
    const el = win.document.createElement('div')
    win.document.body.append(el)
    const { router, stop } = start(el, options)
    await router.isReady()
    for (const [where, pages] of [['at the root', { '/b': 'b', '/a': 'a' }], ['in a layout', { '/in/b': 'in b', '/in/a': 'in a' }]]) {
      const go = async (times) => {
        for (let i = 0; i < times; i++) for (const [path, text] of Object.entries(pages)) {
          await router.push(path)
          if (el.textContent !== text) throw new Error(path + ' shows ' + el.textContent)
        }
      }
      await go(5)
      await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false })
      await go(20)
      const { result } = await session.post('Profiler.takePreciseCoverage')
      await session.post('Profiler.stopPreciseCoverage')
      const calls = result.filter(({ url }) => url === 'app.js').flatMap(({ functions }) => functions).reduce((sum, { ranges }) => sum + ranges[0].count, 0)
      counts[name + ' ' + where] = calls / 40
    }
    stop()
    router.destroy()
  }
  parentPort.postMessage(counts)
})()
`

const APPS = {
  'no title and no head': { hasTitles: false, hasHead: false },
  'a head and no title': { hasTitles: false, hasHead: true },
  'titles and no head': { hasTitles: true, hasHead: false },
  'titles and a head': { hasTitles: true, hasHead: true },
}

/** The calls of one navigation in each app. */
async function callsOf(hasTitles: boolean): Promise<Record<string, number>> {
  const { outputFiles } = await build({
    stdin: { contents: APP, resolveDir: PACKAGE, loader: 'js' },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'app',
    platform: 'browser',
    conditions: ['bun'],
    jsx: 'automatic',
    jsxImportSource: '@pyreon/core',
    define: { 'process.env.NODE_ENV': '"production"', 'globalThis.__PYREON_ROUTER_TITLES__': String(hasTitles), 'import.meta.url': '"app.js"' },
    // The packages read their own name and version, and esbuild gives a file of JSON no names.
    plugins: [
      {
        name: 'package-json',
        setup: ({ onLoad }) =>
          onLoad({ filter: /package\.json$/ }, ({ path }) => {
            const { name, version } = JSON.parse(readFileSync(path, 'utf8')) as { name: string; version: string }

            return { contents: `export const name = ${JSON.stringify(name)}, version = ${JSON.stringify(version)}`, loader: 'js' }
          }),
      },
    ],
  })
  const worker = new Worker(COUNTER, { eval: true, workerData: { code: outputFiles[0]!.text, apps: APPS } })
  try {
    return await new Promise((done, failed) => worker.once('message', done).once('error', failed))
  } finally {
    await worker.terminate()
  }
}

describe('the calls that the titles of routes add to a navigation', () => {
  let added: Record<string, number>

  beforeAll(async () => {
    const [on, off] = await Promise.all([callsOf(true), callsOf(false)])
    added = Object.fromEntries(Object.entries(on).map(([name, calls]) => [name, calls - off[name]!]))
  })

  it.each([
    ['no title and no head', 0],
    ['a head and no title', 0],
    // Whether a head writes the title.
    ['titles and no head', 1],
    // That question, the title with its template, and the write.
    ['titles and a head', 8],
  ])('%s: %i', (app, most) => {
    expect(added[`${app} at the root`]).toBeLessThanOrEqual(most)
    expect(added[`${app} in a layout`]).toBeLessThanOrEqual(most)
  })

  it('counts at all: with titles and a head there are some', () => {
    expect(added['titles and a head at the root']).toBeGreaterThan(0)
  })
})
