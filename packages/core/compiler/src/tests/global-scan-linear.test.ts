/**
 * The declaration scan behind `globalIntact` (#5244) is linear in the source.
 *
 * It used to be a regex whose comment-or-whitespace gap backtracked
 * quadratically: `function` followed by 20,000 spaces took about 950 ms, and
 * 40,000 `/**\/` about 3.2 s. And 16,000 unclosed `function /*` rescanned to the
 * end of the source once each (JS 4.0 s, Rust 0.44 s). It is now a forward scan
 * that skips each gap once and finds comment ends by binary search over
 * positions collected once. Proven by counting (`countStringOps`), not by a
 * clock: no regex runs, and the work at twice the input size is at most twice
 * the work (plus a constant).
 */
import { countStringOps } from '@pyreon/test-utils'
import { describe, expect, it } from 'vitest'
import { createGapIndex, declaresGlobal } from '../jsx'

const SHAPES: Record<string, (n: number) => string> = {
  'a long whitespace gap': (n) => `function${' '.repeat(n)}x() {}`,
  'a long newline gap': (n) => `function${'\n'.repeat(n)}x() {}`,
  'many empty block comments': (n) => `function ${'/**/'.repeat(n)}x() {}`,
  'many unclosed block comments': (n) => 'const t = `' + 'function /*'.repeat(n) + '`',
  'many line comments on one line': (n) => 'const t = `' + 'function //'.repeat(n) + '`',
  'many generator stars and comments': (n) => `function /**/ * ${'/* c */ '.repeat(n)}x() {}`,
}

function work(src: string) {
  return countStringOps(() => declaresGlobal(createGapIndex(src), 'parseInt'))
}

describe('the global declaration scan is linear (#5244)', () => {
  for (const [label, make] of Object.entries(SHAPES)) {
    it(`${label}: no regex, and twice the input costs at most twice the work`, () => {
      const small = work(make(20_000))
      const large = work(make(40_000))
      expect(small.result).toBe(false)
      expect(large.result).toBe(false)
      expect(large.regexSources).toEqual([])
      expect(large.stringCalls).toBeLessThanOrEqual(2 * small.stringCalls + 16)
      expect(large.indexOfScanned).toBeLessThanOrEqual(2 * small.indexOfScanned + 16)
      expect(large.indexOfScanned).toBeLessThanOrEqual(4 * make(40_000).length)
    })
  }

  it('the same verdicts on declarations after long gaps', () => {
    const gap = ' '.repeat(20_000)
    const comments = '/**/'.repeat(40_000)
    expect(declaresGlobal(createGapIndex(`function${gap}parseInt(s) {}`), 'parseInt')).toBe(true)
    expect(declaresGlobal(createGapIndex(`function ${comments}parseInt(s) {}`), 'parseInt')).toBe(
      true,
    )
    expect(
      declaresGlobal(createGapIndex(`function* ${comments} * parseInt(s) {}`), 'parseInt'),
    ).toBe(false)
    expect(
      declaresGlobal(createGapIndex(`function ${comments}* ${comments}parseInt(s) {}`), 'parseInt'),
    ).toBe(true)
    expect(declaresGlobal(createGapIndex(`class //${gap}\nparseInt {}`), 'parseInt')).toBe(true)
    expect(declaresGlobal(createGapIndex(`function /* parseInt */ f() {}`), 'parseInt')).toBe(false)
    expect(declaresGlobal(createGapIndex(`function /* x */ y */ parseInt(1)`), 'parseInt')).toBe(
      false,
    )
    expect(declaresGlobal(createGapIndex(`myfunction parseInt`), 'parseInt')).toBe(false)
    expect(declaresGlobal(createGapIndex(`function parseIntX() {}`), 'parseInt')).toBe(false)
  })
})
