/**
 * An index.html without one or all of Pyreon's placeholders: the static build,
 * the built server and dev write the page inside the document, and all three
 * stop with the same message when there is no place for it.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer } from 'vite'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { ZeroServer } from '../../entry-server'
import type { RenderMode } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const BUILD_TIMEOUT_MS = 180_000
const ENTRY = '<script type="module" src="/src/entry-client.ts"></script>'

const page = (head: string, app: string, scripts: string) =>
  `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8">${head}</head>\n<body><div id="app">${app}</div>${ENTRY}${scripts}</body>\n</html>\n`

/** The index.html of each app. */
const APPS = {
  'all three placeholders': page('<!--pyreon-head-->', '<!--pyreon-app-->', '<!--pyreon-scripts-->'),
  'no head placeholder': page('', '<!--pyreon-app-->', '<!--pyreon-scripts-->'),
  'no app placeholder': page('<!--pyreon-head-->', '<i>Loading</i>', '<!--pyreon-scripts-->'),
  'no scripts placeholder': page('<!--pyreon-head-->', '<!--pyreon-app-->', ''),
  'no placeholder at all': page('', '', ''),
}

const NO_PLACE = `<!doctype html><html><head></head><body><div id="root"></div>${ENTRY}</body></html>`
const MESSAGE = '[Pyreon] The HTML template (index.html in a zero app) has no <!--pyreon-app-->, and no element with id="app" to put the page into.'

const made: string[] = []

afterAll(() => Promise.all(made.map((dir) => rm(dir, { recursive: true, force: true }))))

function makeApp(indexHtml: string): string {
  const root = resolve(import.meta.dirname, `.tmp-fixture-template-slots-${made.length}`)
  made.push(root)
  mkdirSync(join(root, 'src/routes'), { recursive: true })
  writeFileSync(join(root, 'index.html'), indexHtml)
  writeFileSync(join(root, 'src/entry-client.ts'), "import { routes } from 'virtual:zero/routes'\n\nexport const count = routes.length\n")
  writeFileSync(join(root, 'src/routes/index.ts'), `import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { useLoaderData } from '@pyreon/router'

export const loader = () => ({ word: 'loaded' })

export default function Home() {
  useHead({ title: 'Home', htmlAttrs: { lang: 'cs' } })
  const data = useLoaderData()

  return h('main', null, 'The word is ', data().word)
}
`)

  return root
}

const config = (root: string, mode: RenderMode) => ({
  root,
  configFile: false as const,
  logLevel: 'silent' as const,
  plugins: [pyreon(), ...zeroPlugin({ mode })],
  resolve: { conditions: ['bun'] },
  ssr: { resolve: { conditions: ['bun'] } },
})

const buildApp = (root: string, mode: RenderMode) => build({ cacheDir: testCacheDir(), ...config(root, mode), build: { outDir: `dist-${mode}`, emptyOutDir: true } })

const pageFrom = {
  ssg: async (indexHtml: string) => {
    const root = makeApp(indexHtml)
    await buildApp(root, 'ssg')

    return readFileSync(join(root, 'dist-ssg/index.html'), 'utf8')
  },
  ssr: async (indexHtml: string) => {
    const root = makeApp(indexHtml)
    await buildApp(root, 'ssr')
    // This process has loaded @pyreon/* from src; the built server brings its own copy.
    vi.stubEnv('PYREON_SINGLE_INSTANCE', 'silent')
    allowSecondCopyOfRegistered({ rebind: true })
    const { default: server } = (await import(pathToFileURL(join(root, 'dist-ssr/server/entry-server.js')).href)) as { default: ZeroServer }

    return (await server(new Request('http://site.test/'))).text()
  },
  dev: async (indexHtml: string) => {
    const server = await createServer({ cacheDir: testCacheDir(), ...config(makeApp(indexHtml), 'ssr'), server: { port: 0, host: '127.0.0.1' } })
    try {
      await server.listen()
      const { port } = server.httpServer!.address() as { port: number }

      return await (await devFetch(`http://127.0.0.1:${port}/`, '/', { headers: { accept: 'text/html' } })).text()
    } finally {
      await server.close()
    }
  },
}

describe.each(['ssg', 'ssr', 'dev'] as const)('%s', { timeout: Math.max(BUILD_TIMEOUT_MS, DEV_SERVER_TEST_TIMEOUT_MS) }, (way) => {
  it.each(Object.entries(APPS))('the page stands inside the document: %s', async (_name, indexHtml) => {
    const html = await pageFrom[way](indexHtml)
    const [, head = '', body = ''] = /^<!doctype html>\s*<html lang="cs"[^>]*>\s*<head>([^]*)<\/head>\s*<body[^>]*>([^]*)<\/body>\s*<\/html>\s*$/i.exec(html) ?? []

    expect(head.match(/<title>/g)).toHaveLength(1)
    expect(head).toContain('<title>Home</title>')
    expect(body).toMatch(/<div id="app"><div[^>]*data-pyreon-router-view[^>]*><main>The word is (?:<!--[^>]*-->)*loaded/)
    expect(body.match(/__PYREON_LOADER_DATA__=/g)).toHaveLength(1)
    expect(html).not.toMatch(/<!--pyreon-(?:head|app|scripts)-->|Loading/)
  })
})

it.each(['ssg', 'ssr'] as const)('%s: the build stops when index.html has no place for the page', async (mode) => {
  await expect(buildApp(makeApp(NO_PLACE), mode)).rejects.toThrow(MESSAGE)
}, BUILD_TIMEOUT_MS)

it('dev: the page says what index.html lacks', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const html = await pageFrom.dev(NO_PLACE)
  log.mockRestore()

  expect(html).toContain('no element with id=')
}, DEV_SERVER_TEST_TIMEOUT_MS)
