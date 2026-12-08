/**
 * The islands runtime of an islands-only page carries the island prop DECODER
 * and never the ENCODER, for an app that resolves `@pyreon/server` from its
 * shipped `lib/` (the `import` condition), not only from `src/`.
 *
 * Hydrating an island decodes its props; only `island()` (an island that
 * renders another island in the browser) encodes. zero groups `island()` and
 * the encoder apart from the runtime (`islandsRuntimeChunk`), by module path.
 * In `lib/`, the package's own build decides which file holds which function:
 * when it put the encoder in a chunk file with the decoder, the runtime group
 * took that file whole and every islands-only page downloaded the encoder.
 *
 * Built for real with the shipped `lib/client.js`: an entry that hydrates
 * islands, and an island that renders an `island()`, loaded on demand.
 */
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, type Rolldown } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'
import { islandsRuntimeChunk } from '../client-flags-plugin'
import { testCacheDir } from './vite-test-cache'

/** `@pyreon/server/client` as a consumer without the `bun` condition resolves it: the `import` target. */
const serverDir = realpathSync(join(import.meta.dirname, '..', '..', 'node_modules', '@pyreon', 'server'))

const exportsMap = (JSON.parse(readFileSync(join(serverDir, 'package.json'), 'utf8')) as {
  exports: Record<string, { import: string }>
}).exports

const SHIPPED_CLIENT = join(serverDir, exportsMap['./client']!.import)

const root = mkdtempSync(join(tmpdir(), 'pyreon-island-encoder-lib-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** Distinctive text of each half of the codec in the unminified lib. */
const ENCODER = 'function encodeIslandProps('
const DECODER = 'function decodeIslandProps('

async function buildApp(): Promise<Rolldown.OutputChunk[]> {
  writeFileSync(
    join(root, 'entry.js'),
    "import { hydrateIslandsAuto } from '@pyreon/server/client'\nhydrateIslandsAuto({ Nested: () => import('./nested.js') })\n",
  )
  writeFileSync(
    join(root, 'nested.js'),
    "import { island } from '@pyreon/server/client'\nexport default island(() => import('./leaf.js'), { name: 'Leaf' })\n",
  )
  writeFileSync(join(root, 'leaf.js'), 'export default () => null\n')
  const { rolldownOptions } = islandsRuntimeChunk(true)
  const out = await build({
    cacheDir: testCacheDir(),
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: [{ find: /^@pyreon\/server\/client$/, replacement: SHIPPED_CLIENT }] },
    build: {
      write: false,
      minify: false,
      modulePreload: false,
      rolldownOptions: {
        ...rolldownOptions,
        input: join(root, 'entry.js'),
        // Only `@pyreon/server` is under test; the rest of the framework stays out.
        external: (id: string) => id.startsWith('@pyreon/') && !id.startsWith('@pyreon/server'),
      },
    },
  })
  const result = Array.isArray(out) ? out[0]! : out
  if (!('output' in result)) throw new Error('expected a build result, not a watcher')

  return result.output.filter((o): o is Rolldown.OutputChunk => o.type === 'chunk')
}

describe('islands runtime from the shipped lib/', () => {
  it('holds the decoder and not the encoder; the encoder loads with island()', async () => {
    const chunks = await buildApp()
    const runtime = chunks.filter((c) => c.code.includes(DECODER))
    expect(runtime.map((c) => c.fileName)).toHaveLength(1)
    expect(runtime[0]!.name).toBe('islands-runtime')
    expect(runtime[0]!.code.includes(ENCODER), `${runtime[0]!.fileName} carries the encoder`).toBe(false)
    const encoder = chunks.filter((c) => c.code.includes(ENCODER))
    expect(encoder.map((c) => c.name)).toEqual(['island'])
    // Loaded only on demand: the entry's static imports never reach it.
    const entry = chunks.find((c) => c.isEntry)!
    const staticClosure = new Set<string>()
    const queue = [entry.fileName]
    while (queue.length > 0) {
      const file = queue.pop()!
      if (staticClosure.has(file)) continue
      staticClosure.add(file)
      queue.push(...(chunks.find((c) => c.fileName === file)?.imports ?? []))
    }
    expect([...staticClosure]).not.toContain(encoder[0]!.fileName)
  }, 60_000)
})
