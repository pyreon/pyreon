// @vitest-environment node
//
// `renderToStream` yields bytes (#5377): Node refuses a `Response` whose stream
// yields strings, Bun takes it. The same cases run in both runtimes.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { streamBytesCases } from './fixtures/stream-bytes'

const BUN = spawnSync('bun', ['--version'], { encoding: 'utf8' }).status === 0
const FIXTURE = fileURLToPath(new URL('./fixtures/stream-bytes.ts', import.meta.url))

const EXPECTED = {
  replaced: [true, true],
  response: '<p>Hello 🐎</p>',
  bytes: true,
  chunks: 2,
  split: true,
  halfAtTheEnd: '<p>a\uFFFD</p>',
  onlyHalf: '\uFFFD',
  piped: '<p>žluťoučký 🐎</p>',
  suspense: true,
  empty: 0,
}

describe('renderToStream yields UTF-8 bytes', () => {
  it('in Node', async () => {
    expect(process.versions.bun).toBeUndefined()
    expect(await streamBytesCases()).toEqual(EXPECTED)
  })

  it.skipIf(!BUN)('in Bun', () => {
    const run = spawnSync('bun', [FIXTURE], { encoding: 'utf8', timeout: 30_000 })
    expect(run.status, run.stderr).toBe(0)
    expect(JSON.parse(run.stdout.trim().split('\n').at(-1)!)).toEqual(EXPECTED)
  })
})
