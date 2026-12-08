// @vitest-environment node
//
// `holdUntilBodyEnds` on Bun's wire (#5067 review A6): the held response is
// re-wrapped around a stream, and reading `.body` before copying the headers
// made Bun drop the type a `Blob` body carries. The fixture serves held
// bodies through `Bun.serve` in a `bun` child process.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const BUN = spawnSync('bun', ['--version'], { encoding: 'utf8' }).status === 0
const FIXTURE = fileURLToPath(new URL('./fixtures/hold-body-bun-wire.ts', import.meta.url))

describe.skipIf(!BUN)('holdUntilBodyEnds on Bun’s wire', () => {
  it('a string and a Blob body keep their Content-Type and length', () => {
    const run = spawnSync('bun', [FIXTURE], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, NODE_ENV: 'production' } })
    expect(run.status, run.stderr).toBe(0)
    expect(JSON.parse(run.stdout.trim().split('\n').at(-1)!)).toEqual({
      string: { type: 'text/plain', length: '2', bytes: 2 },
      blob: { type: 'image/png', length: '3', bytes: 3 },
    })
  })
})
