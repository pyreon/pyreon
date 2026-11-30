/**
 * Islands-only pages (#4371): where the code the client entry and the islands
 * BOTH need goes, on the built output of a real SSG build.
 *
 * The fixture is built with every page islands-only (`'/**'` rule, so
 * `__ZERO_APP_PAGES__` is false) and with `entry-client-shared.ts`, an entry
 * that reads a signal itself (an app's colour mode or store), next to the
 * `Counter` island, which reads signals too. (An app with app pages keeps the
 * runtime to its own dependencies: `islands-only-build.test.ts`.) The signal core must live in ONE chunk, the
 * `islands-runtime` group chunk, that the entry and every island import it
 * from: not copied into the entry (the islands then imported the reactive
 * core from the entry AND the runtime, measured on pyreon.dev at about 1 KB
 * gzip more per page) and not split into a chunk of its own (one more request
 * on every page).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildIslandsOnlyFixture, FIXTURE } from './fixture-islands-only/build'

let dist = ''
const chunks = new Map<string, string>()

/** The signal write path (`signal.ts` `_set`): property names survive minification. */
const SIGNAL_CORE = 'Object.is(this._v,'

const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*"\.\/([^"]+\.js)"/g

const staticImports = (file: string): string[] =>
  [...(chunks.get(file) ?? '').matchAll(STATIC_IMPORT)].map((m) => m[1]!)

const holding = (needle: string): string[] =>
  [...chunks].filter(([, code]) => code.includes(needle)).map(([file]) => file)

beforeAll(async () => {
  dist = await mkdtemp(join(tmpdir(), 'pyreon-islands-only-shared-'))
  await buildIslandsOnlyFixture(dist, undefined, { '/**': { hydrate: 'islands' } }, '/src/entry-client-shared.ts')
  for (const file of readdirSync(join(dist, 'assets'))) {
    if (file.endsWith('.js')) chunks.set(file, readFileSync(join(dist, 'assets', file), 'utf8'))
  }
}, 180_000)

afterAll(async () => {
  await rm(dist, { recursive: true, force: true })
  await rm(join(FIXTURE, '__pyreon-zero-ssg-entry.js'), { force: true })
})

describe('islands-only pages — code the entry and the islands share', () => {
  it('the signal core is in exactly one chunk, the islands runtime', () => {
    const files = holding(SIGNAL_CORE)
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^islands-runtime-/)
  })

  it('the entry imports it from that chunk instead of carrying a copy', () => {
    const html = readFileSync(join(dist, 'static', 'index.html'), 'utf8')
    const entry = /<script type="module"[^>]*src="\/assets\/([^"]+)"/.exec(html)![1]!
    expect(chunks.get(entry)).not.toContain(SIGNAL_CORE)
    expect(staticImports(entry)).toContain(holding(SIGNAL_CORE)[0])
  })

  it('the runtime chunk never imports the entry (no cycle through Vite\'s preload helper)', () => {
    const html = readFileSync(join(dist, 'static', 'index.html'), 'utf8')
    const entry = /<script type="module"[^>]*src="\/assets\/([^"]+)"/.exec(html)![1]!
    const runtime = holding(SIGNAL_CORE)[0]!
    expect(staticImports(runtime)).not.toContain(entry)
  })

  it('the island imports it from that chunk too', () => {
    const counter = [...chunks.keys()].find((f) => f.startsWith('Counter-'))!
    expect(counter).toBeTruthy()
    expect(chunks.get(counter)).not.toContain(SIGNAL_CORE)
    expect(staticImports(counter)).toContain(holding(SIGNAL_CORE)[0])
  })
})
