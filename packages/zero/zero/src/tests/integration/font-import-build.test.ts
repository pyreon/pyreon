/**
 * `import font from './x.woff2?font'` in real builds and in the dev server: the
 * descriptor in the page and in the client bundle, the `@font-face` rule in the
 * app's CSS and the preload link all name one file, and that file exists. A plain
 * import of a file in `public/` is here too: the page has its address as well.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build, createServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FontDescriptor } from '../../font-import-plugin'
import type { RenderMode } from '../../types'
import { zeroPlugin } from '../../vite-plugin'
import { testCacheDir } from '../vite-test-cache'
import { DEV_SERVER_TEST_TIMEOUT_MS, devFetch } from './dev-server-budget'

const APP = resolve(import.meta.dirname, '.tmp-fixture-font-import')
const BUILD_TIMEOUT_MS = 120_000

beforeAll(() => {
  mkdirSync(APP, { recursive: true })
  copyFileSync(resolve(import.meta.dirname, 'fixture-build/index.html'), join(APP, 'index.html'))
  const write = (file: string, content: string) => {
    mkdirSync(join(APP, file, '..'), { recursive: true })
    writeFileSync(join(APP, file), content)
  }
  // Smaller than Vite's limit for `data:` addresses. The name needs escapes in an address.
  write('src/fonts/display-bold.woff2', 'the display font')
  write('src/fonts/my serif.ttf', 'the serif font')
  write('public/fonts/inter-300-italic.woff', 'the public font')
  write('src/entry-client.ts', "import { routes } from 'virtual:zero/routes'\nimport { startClient } from '@pyreon/zero/client'\n\nstartClient({ routes })\n")
  write('src/routes/index.tsx', `
import { h } from '@pyreon/core'
import { usePreloadFont } from '@pyreon/zero'
import inter from '/fonts/inter-300-italic.woff?font'
import plain from '/fonts/inter-300-italic.woff'
import display from '../fonts/display-bold.woff2?font'
import other from "../fonts/display-bold.woff2?font&family=It's%20other&weight=300&style=italic&display=optional"
import serif from '../fonts/my serif.ttf?font'

export default function Home() {
  usePreloadFont(display)
  const seen = { display, other, inter, serif, plain, name: \`\${display}\`, frozen: Object.isFrozen(display) }

  return h('pre', null, JSON.stringify(seen))
}
`)
})

afterAll(() => rm(APP, { recursive: true, force: true }))

const config = (base: string, mode: RenderMode) => ({
  root: APP,
  configFile: false as const,
  logLevel: 'error' as const,
  base,
  plugins: [pyreon(), ...zeroPlugin({ mode })],
  resolve: { conditions: ['bun'] },
  ssr: { resolve: { conditions: ['bun'] } },
})

async function buildApp(base: string, mode: RenderMode) {
  const dist = mkdtempSync(join(APP, 'dist-'))
  await build({ cacheDir: testCacheDir(), ...config(base, mode), build: { outDir: dist, emptyOutDir: true } })
  const read = (file: string) => readFileSync(join(dist, file), 'utf8')
  const files = readdirSync(dist, { recursive: true }).map(String)

  return { dist, read, files, all: (ending: string) => files.filter((file) => file.endsWith(ending)).map(read).join('\n') }
}

type Seen = Record<'display' | 'other' | 'inter' | 'serif', FontDescriptor> & { plain: string; name: string; frozen: boolean }

const seenIn = (html: string): Seen => {
  const text = /<pre>(.*?)<\/pre>/s.exec(html)?.[1] ?? '{}'
  const entities: Record<string, string> = { '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>', '&amp;': '&' }

  return JSON.parse(text.replace(/&(?:quot|#39|lt|gt|amp);/g, (entity) => entities[entity]!)) as Seen
}

/** The `@font-face` rules of a stylesheet, as the address and the family of each. */
const rulesOf = (css: string) =>
  [...css.matchAll(/@font-face\s*\{[^}]*\}/g)].map(([rule]) => ({
    family: /font-family:\s*([^;}]+)/.exec(rule)?.[1]?.replace(/\\(.)/g, '$1').replace(/^["'](.*)["']$/, '$1'),
    src: /url\(["']?([^"')]+)["']?\)/.exec(rule)?.[1],
    weight: Number(/font-weight:\s*(\d+)/.exec(rule)?.[1] ?? 400),
  }))

const byFamily = (a: { family?: string | undefined }, b: { family?: string | undefined }) => String(a.family).localeCompare(String(b.family))

const FONTS = ['display', 'other', 'inter', 'serif'] as const

/** What the names of the files and the queries say. */
const DESCRIBED = {
  display: { family: 'display', weight: 700, style: 'normal', display: 'swap', type: 'font/woff2' },
  other: { family: "It's other", weight: 300, style: 'italic', display: 'optional', type: 'font/woff2' },
  inter: { family: 'inter', weight: 300, style: 'italic', display: 'swap', type: 'font/woff' },
  serif: { family: 'my serif', weight: 400, style: 'normal', display: 'swap', type: 'font/ttf' },
}

function expectFonts(seen: Seen) {
  for (const name of FONTS) {
    const { src, fontFace, ...described } = seen[name]

    expect(described, name).toEqual(DESCRIBED[name])
    expect(rulesOf(fontFace), name).toEqual([{ family: described.family, src, weight: described.weight }])
  }
  expect({ name: seen.name, frozen: seen.frozen }).toEqual({ name: 'display', frozen: true })
}

describe('a `?font` import', () => {
  it.each(['/', '/app/', 'https://cdn.example.com/x/'])(
    'ssg, base %s: page, CSS, client bundle and preload link name the written files',
    async (base) => {
      const app = await buildApp(base, 'ssg')
      const html = app.read('index.html')
      const seen = seenIn(html)
      const inFonts = (address: string) => existsSync(join(app.dist, decodeURI(address.slice(base.length))))

      expectFonts(seen)
      for (const name of FONTS) {
        const { src } = seen[name]

        expect(src.startsWith(base), src).toBe(true)
        expect(inFonts(src), src).toBe(true)
        expect(app.all('.js'), src).toContain(src.slice(base.length))
      }
      // One file for the two imports of it. The public one keeps its address.
      expect(seen.other.src).toBe(seen.display.src)
      expect(seen.inter.src).toBe(`${base}fonts/inter-300-italic.woff`)
      expect(seen.plain).toBe(seen.inter.src)
      expect(app.files.filter((file) => file.includes('display-bold'))).toHaveLength(1)

      expect(rulesOf(app.all('.css')).sort(byFamily)).toEqual(
        FONTS.map((name) => ({ family: seen[name].family, src: seen[name].src, weight: seen[name].weight })).sort(byFamily),
      )
      expect(html).toMatch(new RegExp(`<link rel="preload" as="font" href="${seen.display.src}" type="font/woff2" crossorigin="anonymous"`))
    },
    BUILD_TIMEOUT_MS,
  )

  it(
    'spa, base ./: the stylesheet names the file from its own folder',
    async () => {
      const app = await buildApp('./', 'spa')
      const sheet = app.files.find((file) => file.endsWith('.css'))!
      const rules = rulesOf(app.read(sheet))

      expect(rules).toHaveLength(FONTS.length)
      for (const { src } of rules) expect(existsSync(join(app.dist, sheet, '..', decodeURI(src!))), src).toBe(true)
    },
    BUILD_TIMEOUT_MS,
  )

  it(
    'ssr: the server renders the address of the file that the client build wrote',
    async () => {
      const app = await buildApp('/app/', 'ssr')
      const written = app.files.filter((file) => /^client\/.*display-bold/.test(file)).map((file) => file.replace('client/', '/app/'))
      const server = app.files.filter((file) => file.endsWith('.js') && !file.startsWith('client/')).map(app.read).join('\n')

      expect(written).toHaveLength(1)
      expect(server).toContain(written[0])
    },
    BUILD_TIMEOUT_MS,
  )

  it.each(['/', '/app/'])(
    'dev, base %s: the server answers every address, and the browser gets the rules',
    async (base) => {
      const server = await createServer({ cacheDir: testCacheDir(), ...config(base, 'ssr'), server: { port: 0, host: '127.0.0.1' } })
      try {
        await server.listen()
        const { port } = server.httpServer!.address() as { port: number }
        const get = async (path: string, accept = '*/*') => {
          const response = await devFetch(`http://127.0.0.1:${port}${path}`, path, { headers: { accept } })

          return { status: response.status, text: await response.text() }
        }
        const seen = seenIn((await get(base, 'text/html')).text)

        expectFonts(seen)
        for (const name of FONTS) {
          const { src } = seen[name]

          expect(src.startsWith(base), src).toBe(true)
          expect((await get(src)).text, src).toMatch(/^the \w+ font$/)
        }
        expect(seen.plain).toBe(seen.inter.src)

        // As the browser loads it: the route, the font module, its stylesheet.
        const route = await get(`${base}src/routes/index.tsx`)
        const fontModule = /from "([^"]*display-bold\.woff2\?[^"]*)"/.exec(route.text)?.[1]
        const descriptor = await get(fontModule!)
        const stylesheet = /import "([^"]*font-face[^"]*)"/.exec(descriptor.text)?.[1]
        const { text } = await get(stylesheet!)

        expect(rulesOf(JSON.parse(/__vite__css = (".*")/.exec(text)![1]!))).toEqual([{ family: 'display', src: seen.display.src, weight: 700 }])
      } finally {
        await server.close()
      }
    },
    DEV_SERVER_TEST_TIMEOUT_MS,
  )
})
