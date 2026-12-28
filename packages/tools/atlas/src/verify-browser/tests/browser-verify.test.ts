/**
 * Unit half of the browser verify runner: the verdict-merge derivation and the
 * snapshot comparison. The browser half (real Chromium, real coverage
 * bridge, real screenshots) is proven by the subprocess e2e in
 * `e2e/atlas-verify-browser.spec.ts` — these tests pin the pure rules so a
 * refactor can't silently drift `ok`/`checked` away from the pipeline's
 * derivation.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { VerifyVerdict } from '../../core'
import {
  axeReportToCheck,
  comparePngs,
  countSnapshots,
  mergeA11y,
  mergeBrowserVerdict,
  snapshotFailures,
  snapshotScenario,
  unusedBaselines,
  writeAtomic,
} from '../runner'
import { decodePng, encodePng } from '../png'

const PASS = { status: 'pass' } as const
const FAIL = { status: 'fail', findings: [{ code: 'mount-threw' as const, message: 'boom' }] } as const
const SKIP = { status: 'skip' } as const

describe('mergeBrowserVerdict', () => {
  it('upgrades a scan verdict: browser checks replace the stubs, node checks survive', () => {
    const scan: VerifyVerdict = {
      ok: true,
      checked: 3,
      a11y: PASS,
      interaction: PASS,
      reactivityCoverage: SKIP,
      leak: PASS,
      snapshot: SKIP,
      ssrParity: { status: 'skip' },
    }
    const merged = mergeBrowserVerdict(scan, { reactivityCoverage: PASS, snapshot: PASS })
    expect(merged.a11y).toBe(PASS)
    expect(merged.leak).toBe(PASS)
    expect(merged.reactivityCoverage).toEqual(PASS)
    expect(merged.snapshot).toEqual(PASS)
    expect(merged.checked).toBe(5)
    expect(merged.ok).toBe(true)
  })

  it('a browser FAIL flips ok even when every node check passed', () => {
    const scan: VerifyVerdict = {
      ok: true,
      checked: 3,
      a11y: PASS,
      interaction: PASS,
      reactivityCoverage: SKIP,
      leak: PASS,
      snapshot: SKIP,
      ssrParity: { status: 'skip' },
    }
    const merged = mergeBrowserVerdict(scan, { reactivityCoverage: PASS, snapshot: FAIL })
    expect(merged.ok).toBe(false)
    expect(merged.checked).toBe(5)
  })

  it('a node FAIL survives the merge — browser passes cannot launder it', () => {
    const scan: VerifyVerdict = {
      ok: false,
      checked: 3,
      a11y: FAIL,
      interaction: PASS,
      reactivityCoverage: SKIP,
      leak: PASS,
      snapshot: SKIP,
      ssrParity: { status: 'skip' },
    }
    const merged = mergeBrowserVerdict(scan, { reactivityCoverage: PASS, snapshot: PASS })
    expect(merged.ok).toBe(false)
    expect(merged.a11y).toBe(FAIL)
  })

  it('an ssrParity FAIL from the scan survives the merge AND keeps ok false', () => {
    // Regression: the recompute iterated a hand-written key list that omitted
    // `ssrParity`, so the carried-through failure was ignored and a scenario
    // with a real hydration mismatch came out of `verify-browser` as ok:true.
    const scan: VerifyVerdict = {
      ok: false,
      checked: 4,
      a11y: PASS,
      interaction: PASS,
      reactivityCoverage: SKIP,
      leak: PASS,
      snapshot: SKIP,
      ssrParity: FAIL,
    }
    const merged = mergeBrowserVerdict(scan, { reactivityCoverage: PASS, snapshot: PASS })
    expect(merged.ssrParity).toBe(FAIL)
    expect(merged.checked).toBe(6)
    expect(merged.ok).toBe(false)
  })

  it('no prior verdict: node checks default to skip, checked counts only the browser pair', () => {
    const merged = mergeBrowserVerdict(undefined, { reactivityCoverage: PASS, snapshot: SKIP })
    expect(merged.a11y.status).toBe('skip')
    expect(merged.interaction.status).toBe('skip')
    expect(merged.leak.status).toBe('skip')
    expect(merged.checked).toBe(1)
    expect(merged.ok).toBe(true)
  })

  it('all-skip result is NOT ok — zero checks ran is unverified, not verified', () => {
    const merged = mergeBrowserVerdict(undefined, { reactivityCoverage: SKIP, snapshot: SKIP })
    expect(merged.checked).toBe(0)
    expect(merged.ok).toBe(false)
  })
})

/** A solid-colour RGBA PNG, optionally with one pixel recoloured. */
function solidPng(w: number, h: number, rgb: [number, number, number], odd?: { at: number; rgb: [number, number, number] }): Buffer {
  const data = Buffer.alloc(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const c = odd && odd.at === i ? odd.rgb : rgb
    data[i * 4] = c[0]
    data[i * 4 + 1] = c[1]
    data[i * 4 + 2] = c[2]
    data[i * 4 + 3] = 255
  }
  return encodePng(w, h, data)
}

describe('comparePngs', () => {
  it('returns the number of differing pixels', () => {
    // A 10x10 white image with one black pixel far from any slope: 1 of 100.
    const a = solidPng(10, 10, [255, 255, 255])
    const b = solidPng(10, 10, [255, 255, 255], { at: 55, rgb: [0, 0, 0] })
    expect(comparePngs(a, b)).toMatchObject({ sameSize: true, differing: 1 })
  })

  it.each([
    ['an error background that is gone', [0xfe, 0xf2, 0xf2], [255, 255, 255]],
    ['a button in a darker red', [0xdc, 0x26, 0x26], [0xb9, 0x1c, 0x1c]],
    ['one step of one channel', [100, 100, 100], [100, 100, 101]],
  ] as const)('counts every pixel of a small change of colour: %s', (_name, before, after) => {
    const result = comparePngs(solidPng(20, 10, [...before]), solidPng(20, 10, [...after]))
    expect(result).toMatchObject({ differing: 200 })
  })

  it('counts a smoothed edge that is drawn differently', () => {
    // Black, one column of greys, white: the greys of the second image are lighter.
    const edge = (lighter: number): Buffer => {
      const data = Buffer.alloc(9 * 9 * 4, 255)
      for (let y = 0; y < 9; y++) {
        data.set([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255], y * 9 * 4)
        const grey = 90 + y * 8 + lighter
        data.set([grey, grey, grey], (y * 9 + 4) * 4)
      }

      return encodePng(9, 9, data)
    }
    expect(comparePngs(edge(0), edge(20))).toMatchObject({ differing: 9 })
  })

  it('counts a sharp 1px border that has another colour', () => {
    // It lies between the dark button and the bright page, as a smoothed edge does.
    const button = (border: readonly number[]): Buffer => {
      const data = Buffer.alloc(140 * 80 * 4, 255)
      for (let y = 20; y < 60; y++) {
        for (let x = 20; x < 120; x++) {
          const isBorder = x === 20 || x === 119 || y === 20 || y === 59
          data.set(isBorder ? border : [0x25, 0x63, 0xeb], (y * 140 + x) * 4)
        }
      }

      return encodePng(140, 80, data)
    }
    const result = comparePngs(button([0x93, 0xc5, 0xfd]), button([0xf8, 0x71, 0x71]))
    expect(result).toMatchObject({ differing: 2 * 100 + 2 * 38 })
  })

  it('two sizes are not compared pixel by pixel: it names both', () => {
    const result = comparePngs(solidPng(10, 10, [0, 0, 0]), solidPng(12, 10, [0, 0, 0]))
    expect(result).toEqual({ sameSize: false, sizes: '10x10 before, 12x10 now' })
  })

  it('identical images diff to 0', () => {
    expect(comparePngs(solidPng(4, 4, [9, 9, 9]), solidPng(4, 4, [9, 9, 9]))).toMatchObject({ differing: 0 })
  })

  it('the diff image marks exactly the differing pixel red', () => {
    const result = comparePngs(
      solidPng(3, 3, [255, 255, 255]),
      solidPng(3, 3, [255, 255, 255], { at: 4, rgb: [0, 0, 0] }),
    )
    const img = decodePng((result as Extract<typeof result, { sameSize: true }>).diffPng)
    const red = [...Array(9).keys()].filter((i) => img.data[i * 4] === 255 && img.data[i * 4 + 1] === 0)
    expect(red).toEqual([4])
  })
})

describe('snapshotScenario + countSnapshots', () => {
  const pageShowing = (shot: Buffer) => ({ locator: () => ({ screenshot: async () => shot }) })
  const compare = (snapshotDir: string) => ({ snapshotDir, maxDiffPixels: 0, updateSnapshots: false })

  it('a THROWN screenshot is a failure the summary counts (not "0 visual diffs")', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-snap-'))
    const page = {
      locator: () => ({
        screenshot: async (): Promise<Buffer> => {
          throw new Error('Target page, context or browser has been closed')
        },
      }),
    }
    const outcome = await snapshotScenario(page, 'card--default', {
      snapshotDir: dir,
      maxDiffPixels: 0,
      updateSnapshots: false,
    })
    expect(outcome.snapshot.status).toBe('fail')
    expect(outcome.snapshot.findings?.[0]?.code).toBe('snapshot-failed')
    expect(countSnapshots([outcome])).toEqual({ compared: 0, recorded: 0, failed: 1 })
  })

  it('a missing baseline is NOT compared: a skip, and nothing is written', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-snap-'))
    const outcome = await snapshotScenario(pageShowing(solidPng(4, 4, [0, 0, 0])), 'card--default', compare(dir))
    expect(outcome.image).toBe('missing')
    expect(outcome.snapshot.status).toBe('skip')
    expect(outcome.snapshot.findings?.[0]?.code).toBe('baseline-missing')
    expect(outcome.snapshot.findings?.[0]?.fix).toContain('--update-snapshots')
    expect(readdirSync(dir), 'comparing never records').toEqual([])
    expect(countSnapshots([outcome])).toEqual({ compared: 0, recorded: 0, failed: 0 })
  })

  it('a stored baseline that cannot be read is a failure, not a missing one', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-snap-'))
    mkdirSync(join(dir, 'card--default.png'))
    const outcome = await snapshotScenario(pageShowing(solidPng(4, 4, [0, 0, 0])), 'card--default', compare(dir))
    expect(outcome).toMatchObject({ image: 'none', snapshot: { status: 'fail' } })
    expect(outcome.snapshot.findings?.[0]?.message).toContain('EISDIR')
    expect(countSnapshots([outcome])).toEqual({ compared: 0, recorded: 0, failed: 1 })
  })

  it('records a baseline only on request, then compares with it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-snap-'))
    const white = pageShowing(solidPng(4, 4, [255, 255, 255]))
    const recorded = await snapshotScenario(white, 'card--default', { ...compare(dir), updateSnapshots: true })
    expect(recorded.image).toBe('recorded')
    expect(recorded.snapshot.status, 'recording compares nothing').toBe('skip')
    expect(countSnapshots([recorded])).toEqual({ compared: 0, recorded: 1, failed: 0 })

    const same = await snapshotScenario(white, 'card--default', compare(dir))
    expect(same).toEqual({ image: 'compared', snapshot: { status: 'pass' } })
    const changed = await snapshotScenario(pageShowing(solidPng(4, 4, [0, 0, 0])), 'card--default', compare(dir))
    expect(changed.snapshot.status).toBe('fail')
    expect(countSnapshots([same, changed])).toEqual({ compared: 2, recorded: 0, failed: 1 })
  })

  it('a real visual diff fails and writes the actual AND a diff image beside the baseline', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-snap-'))
    writeFileSync(join(dir, 'card--default.png'), solidPng(4, 4, [255, 255, 255]))
    const shot = solidPng(4, 4, [0, 0, 0])
    const page = { locator: () => ({ screenshot: async () => shot }) }
    const outcome = await snapshotScenario(page, 'card--default', {
      snapshotDir: dir,
      maxDiffPixels: 0,
      updateSnapshots: false,
    })
    expect(outcome.snapshot.status).toBe('fail')
    expect(outcome.snapshot.findings?.[0]?.message).toMatch(/diff image to .*card--default\.diff\.png/)
    expect(readFileSync(join(dir, 'card--default.actual.png')).equals(shot)).toBe(true)
    expect(decodePng(readFileSync(join(dir, 'card--default.diff.png'))).width).toBe(4)
    expect(countSnapshots([outcome])).toEqual({ compared: 1, recorded: 0, failed: 1 })
  })
})

describe('the limit is a number of pixels', () => {
  const pageShowing = (shot: Buffer) => ({ locator: () => ({ screenshot: async () => shot }) })

  /** The preview area at its real size, with a badge; its three letters are 5x10 bars with a gap. */
  function badgePng(withText: boolean, width = 1010, height = 220): Buffer {
    const data = Buffer.alloc(width * height * 4, 255)
    const paint = (left: number, top: number, w: number, h: number, rgb: readonly number[]): void => {
      for (let y = top; y < top + h; y++) {
        for (let x = left; x < left + w; x++) data.set(rgb, (y * width + x) * 4)
      }
    }
    paint(20, 20, 64, 20, [10, 88, 202])
    if (withText) for (const left of [30, 42, 54]) paint(left, 25, 5, 10, [255, 255, 255])

    return encodePng(width, height, data)
  }

  async function compareBadge(maxDiffPixels: number, now = badgePng(false)) {
    const snapshotDir = mkdtempSync(join(tmpdir(), 'atlas-snap-'))
    writeFileSync(join(snapshotDir, 'badge--default.png'), badgePng(true))
    const outcome = await snapshotScenario(pageShowing(now), 'badge--default', {
      snapshotDir,
      maxDiffPixels,
      updateSnapshots: false,
    })

    return { snapshotDir, outcome }
  }

  it('a badge that lost its text fails, and the message names the pixels and the option', async () => {
    const { snapshotDir, outcome } = await compareBadge(0)
    expect(outcome.snapshot.status).toBe('fail')
    const [finding] = outcome.snapshot.findings!
    expect(finding!.code).toBe('snapshot-differs')
    expect(finding!.message).toContain('150 pixel(s) differ from the baseline, the limit is 0 (--max-diff-pixels)')
    expect(finding!.fix).toContain('--update-snapshots')
    expect(finding!.fix, 'what to do when nothing was changed').toMatch(/a date, a time or a random value.*fonts/)
    expect(snapshotFailures([{ id: 'badge--default', ...outcome }])).toEqual([
      { id: 'badge--default', message: finding!.message, fix: finding!.fix },
    ])
    expect(existsSync(join(snapshotDir, 'badge--default.diff.png'))).toBe(true)
  })

  it('--max-diff-pixels allows that many and not one more', async () => {
    expect((await compareBadge(150)).outcome.snapshot.status).toBe('pass')
    expect((await compareBadge(149)).outcome.snapshot.status).toBe('fail')
  })

  it('another size fails whatever the limit is', async () => {
    const { snapshotDir, outcome } = await compareBadge(1_000_000, badgePng(true, 1010, 240))
    expect(outcome.snapshot.status).toBe('fail')
    expect(outcome.snapshot.findings?.[0]?.message).toContain('(1010x220 before, 1010x240 now)')
    expect(readdirSync(snapshotDir).sort()).toEqual(['badge--default.actual.png', 'badge--default.png'])
  })

  it('names stored baselines of no scenario, and not the images of a failure', () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-snap-'))
    for (const file of ['a--1.png', 'gone--2.png', 'a--1.actual.png', 'a--1.diff.png', 'notes.txt']) {
      writeFileSync(join(dir, file), '')
    }
    expect(unusedBaselines(dir, new Set(['a--1']))).toEqual(['gone--2'])
    expect(unusedBaselines(join(dir, 'missing'), new Set())).toEqual([])
  })
})

describe('writeAtomic', () => {
  it('replaces the file whole and leaves no tmp sibling behind', () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-atomic-'))
    const path = join(dir, 'atlas-catalog.json')
    writeFileSync(path, 'old')
    writeAtomic(path, '{"new":true}')
    expect(readFileSync(path, 'utf8')).toBe('{"new":true}')
    expect(readdirSync(dir)).toEqual(['atlas-catalog.json'])
  })
})

describe('axe-core in verify-browser (#3803)', () => {
  const report = (over: Partial<Parameters<typeof axeReportToCheck>[0]> = {}) => ({
    status: 'done' as const,
    violations: [] as { id: string; impact: string; help: string; target: string; html: string; nodes: number }[],
    incomplete: 0,
    ...over,
  })
  const v = (id: string, impact: string) => ({ id, impact, help: `${id} help`, target: 'button', html: '<button></button>', nodes: 2 })

  it('violations FAIL with structured axe-violation findings', () => {
    const c = axeReportToCheck(report({ violations: [v('button-name', 'critical')] }))
    expect(c.status).toBe('fail')
    expect(c.findings?.[0]?.code).toBe('axe-violation')
    expect(c.findings?.[0]?.message).toContain('button-name')
  })

  it('a clean run PASSES; incomplete items are reported, not dropped', () => {
    expect(axeReportToCheck(report()).status).toBe('pass')
    const c = axeReportToCheck(report({ incomplete: 3 }))
    expect(c.status).toBe('pass')
    expect(c.findings?.[0]?.code).toBe('axe-incomplete')
  })

  it('a run that did NOT happen is a SKIP with the reason — never a pass', () => {
    const c = axeReportToCheck({ status: 'failed', violations: [], incomplete: 0, error: 'boom' })
    expect(c.status).toBe('skip')
    expect(c.findings?.[0]?.code).toBe('not-run')
    expect(c.findings?.[0]?.message).toContain('boom')
  })

  it('minImpact drops lower-impact violations but keeps unranked ones', () => {
    const r = report({ violations: [v('a', 'minor'), v('b', 'moderate')] })
    expect(axeReportToCheck(r, 'serious').status).toBe('pass')
    expect(axeReportToCheck(r, 'moderate').findings).toHaveLength(1)
    expect(axeReportToCheck(report({ violations: [v('x', 'unknown')] }), 'critical').status).toBe('fail')
  })

  it('merge: a static skip is replaced by axe pass/fail; static FAIL survives an axe pass', () => {
    const staticSkip = { status: 'skip', findings: [{ code: 'nothing-to-check', message: 'run verify-browser' }] } as const
    expect(mergeA11y(staticSkip, { status: 'pass' })).toEqual({ status: 'pass' })
    expect(mergeA11y(undefined, { status: 'pass' }).status).toBe('pass')
    const merged = mergeA11y(FAIL_A11Y, { status: 'pass' })
    expect(merged.status).toBe('fail')
    expect(merged.findings?.map((f) => f.code)).toEqual(['missing-accessible-name'])
  })

  it('merge: axe not run keeps an honest skip — it never becomes a pass', () => {
    const notRun = axeReportToCheck({ status: 'failed', violations: [], incomplete: 0, error: 'no preview' })
    const m = mergeA11y({ status: 'skip' }, notRun)
    expect(m.status).toBe('skip')
    expect(m.findings?.[0]?.message).toContain('no preview')
  })

  it('merge is idempotent: a re-run replaces prior axe findings instead of stacking them', () => {
    const fail = axeReportToCheck(report({ violations: [v('button-name', 'critical')] }))
    const once = mergeA11y({ status: 'skip' }, fail)
    const twice = mergeA11y(once, fail)
    expect(twice).toEqual(once)
    // and when the violation is fixed the verdict recovers
    expect(mergeA11y(once, { status: 'pass' }).status).toBe('pass')
  })

  it('mergeBrowserVerdict: axe FAIL flips ok; absent axe carries the prior a11y unchanged', () => {
    const scan: VerifyVerdict = {
      ok: true, checked: 1, a11y: { status: 'skip' }, interaction: SKIP, reactivityCoverage: SKIP,
      leak: SKIP, snapshot: SKIP, ssrParity: SKIP,
    }
    const failed = mergeBrowserVerdict(scan, {
      reactivityCoverage: PASS, snapshot: PASS,
      a11y: axeReportToCheck(report({ violations: [v('image-alt', 'critical')] })),
    })
    expect(failed.a11y.status).toBe('fail')
    expect(failed.ok).toBe(false)
    const carried = mergeBrowserVerdict(scan, { reactivityCoverage: PASS, snapshot: PASS })
    expect(carried.a11y).toBe(scan.a11y)
  })
})

const FAIL_A11Y = {
  status: 'fail',
  findings: [{ code: 'missing-accessible-name' as const, message: 'label is empty' }],
} as const
