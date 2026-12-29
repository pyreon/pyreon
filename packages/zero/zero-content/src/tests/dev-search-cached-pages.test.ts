// @vitest-environment node
/**
 * The search index of the dev server and pages from the compile cache. The
 * cache belongs to the process and the index to one server, so a page the cache
 * answers for still has to go into the index: after a restart of the dev server
 * (an edit of `vite.config.ts`), and when an edit is undone.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import content from '../plugin'

const page = (words: string) => `---\ntitle: One\n---\n\n# One\n\n${words}\n`

let root: string
let file: string
const servers: ViteDevServer[] = []

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'pyreon-dev-search-'))
  file = join(root, 'src/content/docs/one.md')
  await symlink(resolve(process.cwd(), 'node_modules'), join(root, 'node_modules'), 'dir')
  await mkdir(join(root, 'src/content/docs'), { recursive: true })
  await writeFile(
    join(root, 'content.config.mjs'),
    `export default { collections: { docs: { type: 'pages', path: 'src/content/docs', schema: {} } } }`,
  )
  await writeFile(file, page('First words.'))
})

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close()
  await rm(root, { recursive: true, force: true })
})

async function start(): Promise<ViteDevServer> {
  const server = await createServer({
    configFile: false,
    root,
    plugins: [content()],
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0 },
    resolve: { conditions: ['bun'] },
    ssr: { noExternal: ['@pyreon/core', '@pyreon/reactivity'], resolve: { conditions: ['bun'] } },
  })
  servers.push(server)
  await server.listen()

  return server
}

/** The texts of the pages in the index, read the way the browser reads them. */
async function indexed(server: ViteDevServer): Promise<string[]> {
  const origin = server.resolvedUrls!.local[0]!.replace(/\/$/, '')
  const catalog = (await (await fetch(`${origin}/search-index.json`)).json()) as { collections: { url: string }[] }
  const files = await Promise.all(catalog.collections.map(async ({ url }) => (await fetch(origin + url)).json()))

  return (files as { docs: { body: string }[] }[]).flatMap(({ docs }) => docs.map((doc) => doc.body))
}

it('has every page after a restart of the dev server', async () => {
  const first = await start()
  expect(await indexed(first)).toEqual([expect.stringContaining('First words')])
  await first.close()

  expect(await indexed(await start())).toEqual([expect.stringContaining('First words')])
})

it('has the text of a page again when an edit is undone', async () => {
  const server = await start()
  await indexed(server)
  for (const words of ['Second words', 'First words']) {
    await writeFile(file, page(`${words}.`))
    server.watcher.emit('change', file)
    await vi.waitFor(async () => expect(await indexed(server)).toEqual([expect.stringContaining(words)]))
  }
})
