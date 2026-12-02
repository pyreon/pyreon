/**
 * The collection metadata module id is the same string on every path Vite
 * resolves it through. SSR and the build resolve `virtual:zero-content/meta/<id>`
 * as written; in dev the BROWSER requests it as `/@id/__x00__virtual:…` and
 * Vite's transform middleware `decodeURI`s the request first
 * (`url = decodeURI(removeTimestampQuery(req.url))`, then `unwrapId`). A
 * percent-encoded id therefore reached `load` decoded on one path and encoded
 * on the other: `100%` failed to decode, and `a%41` (sent as `a%2541`, decoded
 * by Vite to `a%41`) loaded collection `aA`. Checked at the plugin-hook level
 * for both paths.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultLoader } from '../config-loader'
import content from '../plugin'
import { metaModuleId } from '../virtual-collections'

const NAMES = ['100%', 'a%41', 'aA', 'a b', 'über', 'q?x#y', 'hi!', 'docs-en']

let dir: string

beforeEach(async () => {
  await fs.mkdir(path.join(process.cwd(), 'src', 'tests', '__tmp__'), { recursive: true })
  dir = await fs.mkdtemp(path.join(process.cwd(), 'src', 'tests', '__tmp__', 'meta-id-'))
})

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

async function setup() {
  // Each collection lives in its own directory with one entry whose slug
  // names the collection's index, so a load of the wrong collection shows.
  const collections: Record<string, { type: 'pages'; path: string; schema: object }> = {}
  for (const [i, name] of NAMES.entries()) {
    const rel = `src/content/c${i}`
    collections[name] = { type: 'pages', path: rel, schema: {} }
    await fs.mkdir(path.join(dir, rel), { recursive: true })
    await fs.writeFile(path.join(dir, rel, `entry-${i}.md`), `---\ntitle: T${i}\n---\n\nbody\n`)
  }
  await fs.writeFile(path.join(dir, 'content.config.js'), `export default ${JSON.stringify({ collections })}\n`)
  const plugin = content({ highlight: false, mdxDir: dir, compileJsx: false })
  await (plugin.configResolved as (this: unknown, c: unknown) => Promise<void>).call({}, {
    root: dir,
    command: 'serve',
    logger: { warn: vi.fn(), error: vi.fn() },
  })
  // Dev loads the config through the server's SSR graph; this stand-in
  // loads the real file with a standalone Vite runner.
  await (plugin.configureServer as (this: unknown, s: unknown) => Promise<void>).call({}, {
    ssrLoadModule: (f: string) => defaultLoader(f),
    config: { logger: { warn: vi.fn(), error: vi.fn() } },
  })
  const ctx = { error: (m: string) => { throw new Error(m) }, warn: vi.fn() }
  const resolveId = (s: string) => (plugin.resolveId as (this: unknown, s: string) => string | null).call(ctx, s)
  const load = (id: string) => (plugin.load as (this: unknown, id: string) => Promise<string>).call(ctx, id)

  return { resolveId, load }
}

describe('collection metadata module ids', () => {
  it('contain no "%", so the dev client path and the SSR/build path resolve the same id', () => {
    for (const name of NAMES) {
      const id = metaModuleId(name)
      expect(id, name).not.toContain('%')
      expect(decodeURI(id), name).toBe(id)
    }
    // Plain names are unchanged.
    expect(metaModuleId('docs-en')).toBe('virtual:zero-content/meta/docs-en')
  })

  it('load the right collection through resolveId (SSR / build) and through the decoded browser request (dev)', async () => {
    const { resolveId, load } = await setup()
    for (const [i, name] of NAMES.entries()) {
      const id = metaModuleId(name)
      // SSR / build: the import specifier goes through resolveId as written.
      const resolved = resolveId(id)
      expect(resolved, name).toBe(`\0${id}`)
      const viaResolve = await load(resolved!)
      expect(viaResolve, name).toContain(`slug: "entry-${i}"`)
      // Dev client: `/@id/__x00__<id>` → decodeURI → unwrapId.
      const viaBrowser = await load(`\0${decodeURI(id)}`)
      expect(viaBrowser, name).toBe(viaResolve)
    }
  })
})
