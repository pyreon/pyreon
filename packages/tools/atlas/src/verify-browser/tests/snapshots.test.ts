/**
 * Real-Chromium proof that a small visual change fails `atlas verify-browser`.
 *
 * The preview is wide and mostly empty: all the text of a badge is less than
 * one percent of it. So the limit is a number of pixels, and it is 0. The same
 * run shows that an unchanged component stays at 0 when it is drawn again.
 *
 * Needs Chromium, like `side-effects.test.ts`: skipped loudly where it is absent,
 * a failure where the job provisions it.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { countingServer } from '../../verify/tests/counting-server'
import { decodePng } from '../png'
import { type BrowserVerifyOptions, type BrowserVerifySummary, runBrowserVerify } from '../runner'
import { provisionedChromium } from './chromium'

const HAS_CHROMIUM = (await provisionedChromium('snapshots.test.ts')) !== undefined

/** A port the OS says is free: see `side-effects.test.ts`. */
async function freePort(): Promise<number> {
  const server = await countingServer()
  await server.close()

  return Number(new URL(server.origin).port)
}

const badge = (text: string): string => `import { h } from '@pyreon/core'

export function Badge() {
  return h('span', { style: 'display:inline-block;min-width:64px;height:20px;padding:2px 8px;font:12px sans-serif;color:#fff;background:#0a58ca;border-radius:10px' }, '${text}')
}
`

const CARD = `import { h } from '@pyreon/core'

export function Card() {
  return h('div', { style: 'border:1px solid #888;border-radius:6px;padding:12px;font:14px sans-serif' }, h('h3', null, 'Orders'), h('p', null, 'Three are open, one waits for you.'), h('button', { type: 'button' }, 'Show them'))
}
`

describe('has Chromium wherever the job says it provisions one', () => {
  it('or fails', () => {
    if (process.env.PYREON_REQUIRE_CHROMIUM) {
      expect(HAS_CHROMIUM, 'Chromium must be installed in this job').toBe(true)
    }
  })
})

describe.skipIf(!HAS_CHROMIUM)('atlas verify-browser screenshots (real Chromium)', () => {
  let dir: string

  beforeAll(() => {
    dir = mkdtempSync(join(import.meta.dirname, 'fixtures/run-'))
    mkdirSync(join(dir, 'src'))
    writeFileSync(join(dir, 'atlas.config.ts'), "export default { projects: [{ name: 'Shots', dir: 'src' }] }\n")
    writeFileSync(join(dir, 'src/Badge.ts'), badge('New'))
    writeFileSync(join(dir, 'src/Card.ts'), CARD)
  })

  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  async function verify(options: BrowserVerifyOptions = {}): Promise<BrowserVerifySummary> {
    return await runBrowserVerify({ cwd: dir, port: await freePort(), axe: false, ...options })
  }

  it('an unchanged component passes, a badge without its text fails with the number of pixels', async () => {
    const recorded = await verify({ updateSnapshots: true })
    expect(recorded.snapshotsRecorded).toBe(2)

    const unchanged = await verify()
    expect(unchanged).toMatchObject({ snapshotsCompared: 2, snapshotsFailed: 0, snapshotFailures: [], snapshotsUnused: [] })

    writeFileSync(join(dir, 'src/Badge.ts'), badge(''))
    const changed = await verify()
    expect(changed).toMatchObject({ snapshotsCompared: 2, snapshotsFailed: 1 })
    const [failure] = changed.snapshotFailures
    expect(failure?.id).toContain('badge')
    expect(failure?.message).toContain('the limit is 0 (--max-diff-pixels)')

    // The old limit, one percent of the area, let all of it pass.
    const pixels = Number(/^(\d+) pixel\(s\) differ/.exec(failure!.message)?.[1])
    const image = decodePng(readFileSync(join(dir, 'atlas-snapshots', `${failure!.id}.png`)))
    expect(pixels).toBeGreaterThan(0)
    expect(pixels).toBeLessThan((image.width * image.height) / 100)

    expect((await verify({ maxDiffPixels: pixels })).snapshotsFailed, 'exactly as many are allowed').toBe(0)
    expect((await verify({ maxDiffPixels: pixels - 1 })).snapshotsFailed, 'one too few').toBe(1)
  }, 300_000)

  it('a project without components runs nothing, and its old baselines are named', async () => {
    for (const file of ['Badge.ts', 'Card.ts']) rmSync(join(dir, 'src', file))
    writeFileSync(join(dir, 'src/none.ts'), 'export const none = 1\n')
    const empty = await verify()
    expect(empty).toMatchObject({ scenarios: 0, snapshotsCompared: 0, snapshotsFailed: 0 })
    expect(empty.snapshotsUnused).toHaveLength(2)
  }, 120_000)
})
