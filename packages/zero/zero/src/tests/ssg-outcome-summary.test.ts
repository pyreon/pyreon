/**
 * The build summary must report what PRERENDERED, not what is on disk.
 *
 * When a path fails to prerender the untouched client shell stays in `dist`,
 * so a filesystem walk counts it as a rendered page. A build that rendered
 * four of five printed
 *
 *     ○ 5 prerendered pages (2.20 MB html)
 *
 * and exited 0, with the failure visible only in a console.error above the
 * summary and in `node_modules/.cache/pyreon-zero/ssg-errors.json`. That combination is worse
 * than a plain crash: the last thing on screen said success.
 *
 * Continuing past a failed path stays deliberate — these specs assert the
 * REPORT, not the policy.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { collectBuildStats, formatBuildSummary } from '../build-summary'
import { readSsgOutcome, recordSsgOutcome, resetSsgOutcome } from '../ssg-outcome'

afterEach(() => resetSsgOutcome())

/** A dist with `pages` HTML files, one of which may be a failed shell. */
function dist(pages: number): string {
  const dir = mkdtempSync(join(tmpdir(), 'zero-ssg-summary-'))
  mkdirSync(join(dir, 'assets'), { recursive: true })
  writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="app"></div>')
  for (let i = 1; i < pages; i += 1) {
    mkdirSync(join(dir, `p${i}`), { recursive: true })
    writeFileSync(join(dir, `p${i}`, 'index.html'), `<!doctype html><main>page ${i}</main>`)
  }
  return dir
}

const dirs: string[] = []
const distAt = (n: number): string => {
  const d = dist(n)
  dirs.push(d)
  return d
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

const plain = (stats: Parameters<typeof formatBuildSummary>[0]) =>
  formatBuildSummary(stats, { color: 0, elapsedMs: 10 }).join('\n')

describe('collectBuildStats — the recorded outcome wins over the filesystem', () => {
  it('reports RENDERED pages, not HTML files, when a path failed', () => {
    // The exact shape of the bug: five files on disk, four actually rendered.
    const d = distAt(5)
    recordSsgOutcome({
      rendered: 4,
      bytes: 4000,
      failed: 1,
      failedRoutes: [],
      errorArtifact: 'see node_modules/.cache/pyreon-zero/ssg-errors.json',
    })
    const stats = collectBuildStats(d, 'assets')
    expect(stats.prerendered.count).toBe(4)
    expect(stats.prerendered.failed).toBe(1)
  })

  it('takes the size from the pages, not from the files on disk', () => {
    const d = distAt(5)
    recordSsgOutcome({ rendered: 4, bytes: 4000, failed: 1, failedRoutes: [] })
    expect(collectBuildStats(d, 'assets').prerendered.bytes).toBe(4000)
  })

  it('reports no page when no prerender pass ran: the client shell is not one (#5427)', () => {
    const d = distAt(1)
    const stats = collectBuildStats(d, 'assets')
    expect(stats.prerendered).toEqual({ count: 0, bytes: 0 })
    expect(plain(stats)).not.toContain('prerendered')
  })

  it('carries no failure marker on a clean build', () => {
    const d = distAt(3)
    recordSsgOutcome({ rendered: 3, bytes: 3000, failed: 0, failedRoutes: [] })
    const stats = collectBuildStats(d, 'assets')
    expect(stats.prerendered.count).toBe(3)
    expect(stats.prerendered.failed).toBeUndefined()
  })
})

describe('formatBuildSummary — a failure is the last thing you read', () => {
  it('says how many FAILED, and that the server renders them', () => {
    const d = distAt(5)
    recordSsgOutcome({
      rendered: 4,
      bytes: 4000,
      failed: 1,
      failedRoutes: [],
      errorArtifact: 'see node_modules/.cache/pyreon-zero/ssg-errors.json',
    })
    const out = plain(collectBuildStats(d, 'assets'))
    expect(out).toContain('4 prerendered pages')
    expect(out).toContain('1 page FAILED to prerender')
    expect(out).toContain('node_modules/.cache/pyreon-zero/ssg-errors.json')
    // The consequence, not just the count.
    expect(out).toContain('the server renders it on request instead')
  })

  it('names a route whose getStaticPaths failed, instead of counting it as one page', () => {
    const d = distAt(5)
    recordSsgOutcome({ rendered: 5, bytes: 5000, failed: 0, failedRoutes: ['/posts/:id'] })
    const out = plain(collectBuildStats(d, 'assets'))
    expect(out).toContain('no page of /posts/:id was prerendered, because its getStaticPaths FAILED')
    expect(out).toContain('the server renders them on request instead')
    expect(out).toContain('built with 1 failed route')
    expect(out).not.toContain('failed page')
  })

  it('never claims the failed count as rendered', () => {
    const d = distAt(5)
    recordSsgOutcome({ rendered: 4, bytes: 4000, failed: 1, failedRoutes: [] })
    expect(plain(collectBuildStats(d, 'assets'))).not.toContain('5 prerendered')
  })

  it('stays quiet on a clean build', () => {
    const d = distAt(3)
    recordSsgOutcome({ rendered: 3, bytes: 3000, failed: 0, failedRoutes: [] })
    const out = plain(collectBuildStats(d, 'assets'))
    expect(out).toContain('3 prerendered pages')
    expect(out).not.toContain('FAILED')
  })

  it('reports a total failure rather than printing nothing', () => {
    // count === 0 used to skip the block entirely, so a build where EVERY
    // page failed said nothing at all about prerendering.
    const d = distAt(1)
    recordSsgOutcome({
      rendered: 0,
      failed: 2,
      failedRoutes: [],
      errorArtifact: 'see node_modules/.cache/pyreon-zero/ssg-errors.json',
    })
    const out = plain(collectBuildStats(d, 'assets'))
    expect(out).toContain('0 prerendered pages')
    expect(out).toContain('2 pages FAILED to prerender')
  })
})

describe('the outcome is per-build state', () => {
  it('resets, so a second build in the same process cannot inherit the first', () => {
    recordSsgOutcome({ rendered: 4, bytes: 4000, failed: 1, failedRoutes: [] })
    expect(readSsgOutcome()?.failed).toBe(1)
    resetSsgOutcome()
    expect(readSsgOutcome()).toBeUndefined()
  })
})
