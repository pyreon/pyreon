/**
 * The `404.html` of a static build is the app's not-found page inside its
 * layouts, also in an app whose `[slug].tsx` has a page for every address. The
 * build asks for that page, so no guard, no loader and no `getStaticPaths` hears
 * of an address that nobody opened.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { allowSecondCopyOfRegistered } from '@pyreon/reactivity'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ZeroUserConfig } from '../../vite-plugin'
import { buildRouteStylesFixture } from './fixture-route-styles/build'

/** Inside the package, so the app finds `@pyreon/*`. */
const scratch = mkdtempSync(join(resolve(import.meta.dirname, '../../..'), '.static-404-'))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

/** Every address that a guard or a loader of the app was asked for. The build runs the app in this process. */
const asked = new Set<string>()

beforeEach(() => {
  asked.clear()
  vi.stubGlobal('__asked', asked)
  vi.stubEnv('PYREON_SINGLE_INSTANCE', 'silent')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  allowSecondCopyOfRegistered({ rebind: true })

  return () => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  }
})

const LAYOUT = `
  import { Link, RouterView, useRoute } from '@pyreon/router'
  export function layout() {
    const route = useRoute()

    return <div><header>The site at {() => route().path}</header><Link to="/">Home</Link><RouterView /></div>
  }
`

const notFound = (text: string): string => `
  import { useHead } from '@pyreon/head'
  export default function NotFound() {
    useHead({ title: 'Not found' })

    return <h1>${text}</h1>
  }
`

/** A page for every address, which writes down for which ones it was asked. */
const EVERY = `
  export const getStaticPaths = () => [{ params: { name: 'first' } }]
  export const guard = ({ path }) => void globalThis.__asked.add('guard ' + path)
  export const loader = ({ params }) => void globalThis.__asked.add('loader ' + params.name)
  export default function Every() {
    return <h1>A page</h1>
  }
`

const SITE = { '_layout.tsx': LAYOUT, 'index.tsx': 'export default () => <h1>Home</h1>\n', '_404.tsx': notFound('Nothing here') }

/** Builds an app with these route files. The result reads a file of it: its title and its text. */
async function build(routes: Record<string, string>, zero: ZeroUserConfig = {}): Promise<(file: string) => string | undefined> {
  const root = mkdtempSync(join(scratch, 'app-'))
  const files = {
    'index.html': '<!doctype html><html><head><!--pyreon-head--></head><body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--><script type="module" src="/src/entry-client.ts"></script></body></html>',
    'src/entry-client.ts': 'export {}\n',
    ...Object.fromEntries(Object.entries(routes).map(([file, code]) => [`src/routes/${file}`, code])),
  }
  for (const [file, code] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), code)
  }
  const dist = join(root, 'dist')
  await buildRouteStylesFixture(dist, { mode: 'ssg', ...zero }, {}, root)

  return (file) => {
    if (!existsSync(join(dist, file))) return undefined
    const html = readFileSync(join(dist, file), 'utf8')

    return `${/<title[^>]*>(.*?)<\/title>/.exec(html)?.[1]}: ${html.replace(/^[\s\S]*<body>/, '').replace(/<!--[\s\S]*?-->|<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}`
  }
}

describe('404.html of a static build', { timeout: 60_000 }, () => {
  it.each(['[name].tsx', '[...name].tsx'])('is the not-found page beside %s', async (page) => {
    const read = await build({ ...SITE, [page]: EVERY })

    expect(read('404.html')).toBe('Not found: The site at /404.html Home Nothing here')
    expect(read('first/index.html')).toContain('A page')
    expect([...asked].sort()).toEqual(['guard /first', 'loader first'])
  })

  it('is the one of the site, not of a layout with a parameter', async () => {
    const read = await build({ ...SITE, '[lang]/_layout.tsx': LAYOUT.replace('The site', 'A language'), '[lang]/_404.tsx': notFound('Nothing in this language'), '[lang]/[name].tsx': EVERY.replace("name: 'first'", "lang: 'de', name: 'first'") })

    expect(read('404.html')).toBe('Not found: The site at /404.html Home Nothing here')
  })

  it('is there for each language, with a base', async () => {
    const read = await build({ ...SITE, '[name].tsx': EVERY }, { base: '/docs/', i18n: { locales: ['en', 'de'], defaultLocale: 'en' } })

    expect(read('404.html')).toBe('Not found: The site at /404.html Home Nothing here')
    expect(read('de/404.html')).toBe('Not found: The site at /de/404.html Home Nothing here')
    expect([...asked].filter((address) => address.includes('404'))).toEqual([])
  })

  it('a folder with a layout and no index.tsx has no page and no file', async () => {
    const read = await build({ ...SITE, 'docs/_layout.tsx': LAYOUT.replace('The site', 'The docs'), 'docs/start.tsx': 'export default () => <h1>Start</h1>\n' })

    expect(read('docs/index.html')).toBeUndefined()
    expect(read('docs/start/index.html')).toContain('Start')
  })

  describe('the not-found page stands in the layouts that let it', () => {
    const app = { '(app)/_404.tsx': notFound('Nothing in the app'), '(app)/board.tsx': 'export default () => <h1>Board</h1>\n' }
    const appLayout = LAYOUT.replace('The site', 'The app')
    const { '_404.tsx': _none, ...bare } = SITE
    /** What a layout's guard can say. */
    const steps = {
      'a guard with another path': "export const guard = () => '/login'",
      'a guard with false': 'export const guard = async () => false',
      'a guard with notFound()': "import { notFound } from '@pyreon/router'\nexport const guard = () => notFound()",
    }

    it.each(Object.entries(steps))('%s: alone', async (_name, step) => {
      const text = (read: (file: string) => string | undefined): string | undefined => read('404.html')

      expect(text(await build({ ...SITE, ...app, '(app)/_layout.tsx': `${appLayout}\n${step}\n` }))).toBe('Not found: Nothing here')
      expect(text(await build({ ...bare, ...app, '(app)/_layout.tsx': `${appLayout}\n${step}\n` }))).toBe('Not found: Nothing in the app')
      expect(text(await build({ ...SITE, '_layout.tsx': `${LAYOUT}\n${step}\n` }))).toBe('Not found: Nothing here')
    })

    it.each(['() => true', 'async () => undefined'])('a guard that is %s: in them, also beside a page for every address', async (guard) => {
      const every = "export const getStaticPaths = () => [{ params: { name: 'first' } }]\nexport default () => <h1>A page</h1>\n"
      const refuses = { ...SITE, ...app, '[name].tsx': every, '(app)/_layout.tsx': `${appLayout}\nexport const guard = () => false\n` }
      const lets = { ...refuses, '(app)/_layout.tsx': `${appLayout}\nexport const guard = ${guard}\n` }

      expect((await build(lets))('404.html')).toBe('Not found: The site at /404.html Home The app at /404.html Home Nothing in the app')
      expect((await build(refuses))('404.html')).toBe('Not found: Nothing here')
    })
  })

  it('is there beside a page that needs something in its query', async () => {
    const search = "import { defineSearch } from '@pyreon/router'\nexport const search = defineSearch((raw) => { if (!raw.q) throw new Error('no q'); return { q: raw.q } })\nexport default () => <h1>Results</h1>\n"

    expect((await build({ ...SITE, '[name].tsx': search }))('404.html')).toBe('Not found: The site at /404.html Home Nothing here')
  })

  it('the build says when it has no content', async () => {
    const { '_404.tsx': _none, ...site } = SITE
    const said = (): string => vi.mocked(console.warn).mock.calls.join('\n')
    await build(SITE)
    expect(said()).not.toContain('has no content')

    await build({ ...site, '[lang]/_layout.tsx': LAYOUT, '[lang]/_404.tsx': notFound('Nothing in this language'), '[lang]/team.tsx': 'export default () => <h1>Team</h1>\n' })
    expect(said()).toContain('[zero:ssg] 404.html has no content')
  })

  it('is not written without a not-found page', async () => {
    const { '_404.tsx': _none, ...site } = SITE

    expect((await build({ ...site, '[name].tsx': EVERY }))('404.html')).toBeUndefined()
  })
})
