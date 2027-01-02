import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, runKotlin, runSwift, runWeb } from './differential-harness'

// An operand that has an operator of its own, in the two places where the platforms group it in another way than the web:
// a bound of a count loop in Kotlin, and a comparison beside a comparison in Swift.
const HELPERS = `
function yes(): boolean { return true }
function two(): number { return 2 }
function maybe(n: number): number | undefined { return n > 1 ? n : undefined }
`

/** A count loop that starts, or ends, at a choice. */
const LOOPS = `${HELPERS}
export function c_start(): string { let out = ''; for (let i = yes() ? 1 : 0; i < 4; i++) out = out + i; return out }
export function c_start_other(): string { let out = ''; for (let i = two() > 5 ? 1 : 0; i < 4; i++) out = out + i; return out }
export function c_start_up_to(): string { let out = ''; for (let i = yes() ? 1 : 0; i <= 4; i++) out = out + i; return out }
export function c_start_steps(): string { let out = ''; for (let i = yes() ? 1 : 0; i < 7; i += 2) out = out + i; return out }
export function c_start_down(): string { let out = ''; for (let i = yes() ? 4 : 0; i >= 0; i--) out = out + i; return out }
export function c_start_down_above(): string { let out = ''; for (let i = two() > 5 ? 9 : 4; i > 1; i--) out = out + i; return out }
export function c_start_down_steps(): string { let out = ''; for (let i = yes() ? 7 : 1; i > 0; i -= 2) out = out + i; return out }
export function c_both(): string { let out = ''; for (let i = yes() ? 1 : 0; i < (yes() ? 3 : 1); i++) out = out + i; return out }
export function c_both_steps(): string { let out = ''; for (let i = yes() ? 1 : 0; i <= (two() > 5 ? 1 : 6); i += 2) out = out + i; return out }
export function c_both_down(): string { let out = ''; for (let i = two() > 5 ? 1 : 6; i > (yes() ? 2 : 0); i -= 2) out = out + i; return out }
export function c_limit(): string { let out = ''; for (let i = 0, end = yes() ? 3 : 1; i < end; i++) out = out + i; return out }
export function c_limit_steps(): string { let out = ''; for (let i = 0, end = yes() ? 5 : 1; i < end; i += 2) out = out + i; return out }
export function c_limit_down(): string { let out = ''; for (let i = 5, end = yes() ? 3 : 1; i > end; i--) out = out + i; return out }
export function c_limit_down_other(): string { let out = ''; for (let i = 5, end = two() > 5 ? 3 : 1; i > end; i--) out = out + i; return out }
export function c_limit_down_to(): string { let out = ''; for (let i = 5, end = yes() ? 3 : 1; i >= end; i--) out = out + i; return out }
export function c_fallback(): string { let out = ''; for (let i = maybe(1) ?? 2, end = maybe(1) ?? 4; i < end; i++) out = out + i; return out }
`

/** A comparison whose side is a comparison. */
const COMPARISONS = `${HELPERS}
export function c_left(): string { return two() > 1 === yes() ? 'same' : 'other' }
export function c_right(): string { return yes() === two() > 1 ? 'same' : 'other' }
export function c_both(): string { return two() > 1 === two() > 5 ? 'same' : 'other' }
export function c_not(): string { return two() > 1 !== yes() ? 'other' : 'same' }
export function c_equal(): string { return two() === 2 === yes() ? 'same' : 'other' }
export function c_absent(): string { return maybe(1) === undefined === yes() ? 'same' : 'other' }
export function c_negated(): string { return !yes() === two() > 1 ? 'same' : 'other' }
export function c_truthy(): string { return !!two() === yes() ? 'same' : 'other' }
export function c_value(): string { const fits = two() > 1 === yes(); return String(fits) }
export function c_listed(): string { return [1, 2, 3].filter((n) => n > 1 === yes()).join(',') }
`

const kotlinLoop = (head: string): string => {
  const { code } = emitCorpus(`${HELPERS}\nexport function c_f(): number { let c = 0; for (${head}) c = c + i; return c }`, 'kotlin')

  return /for \(i in (.*)\) \{/.exec(code)?.[1] ?? '(no loop)'
}

describe('an operand with an operator of its own', () => {
  it('a bound that something follows is in parentheses in Kotlin, and no other one', () => {
    expect(kotlinLoop('let i = yes() ? 1 : 0; i < 4; i++')).toBe('(if (yes()) 1L else 0L) until 4L')
    expect(kotlinLoop('let i = 0, end = yes() ? 3 : 1; i < end; i += 2')).toBe('0L until (if (yes()) 3L else 1L) step 2L')
    expect(kotlinLoop('let i = 0, end = yes() ? 3 : 1; i < end; i++')).toBe('0L until if (yes()) 3L else 1L')
    expect(kotlinLoop('let i = two() - 1; i < two() + 1; i++')).toBe('pyreonSub(two(), 1L) until pyreonAdd(two(), 1L)')
  })

  it('a loop down to above a choice stops before it, whichever side it takes', () => {
    // Without the inner parentheses the 1 belongs to the `else` alone: 5, 4, 3 where the web counts 5, 4.
    expect(kotlinLoop('let i = 5, end = yes() ? 3 : 1; i > end; i--')).toBe('5L downTo ((if (yes()) 3L else 1L) + 1)')
    expect(runWeb(LOOPS)[caseNames(LOOPS).indexOf('c_limit_down')]).toBe('54')
  })

  it('a comparison is in parentheses beside a comparison in Swift, and no other side is', () => {
    const { code } = emitCorpus(COMPARISONS, 'swift')
    expect(code).toContain('(two() > 1) == yes()')
    expect(code).toContain('(two() > 1) == (two() > 5)')
    expect(emitCorpus(`${HELPERS}\nexport function c_f(): boolean { return two() > 1 && two() + 1 === 3 }`, 'swift').code).toContain('two() > 1 && pyreonAdd(two(), 1) == 3')
  })

  for (const [name, corpus] of Object.entries({ loops: LOOPS, comparisons: COMPARISONS })) {
    const names = caseNames(corpus)
    const named = (out: string[]): Record<string, string | undefined> => Object.fromEntries(names.map((n, i) => [n, out[i]]))
    const web = named(runWeb(corpus))
    it(`nothing throws on the web, and nothing warns: ${name}`, () => {
      expect(Object.values(web).filter((out) => out?.startsWith('<THROW'))).toEqual([])
      expect([...emitCorpus(corpus, 'swift').warnings, ...emitCorpus(corpus, 'kotlin').warnings]).toEqual([])
    })
    it.runIf(canRunSwift())(`Swift gives what the web gives: ${name}`, () => expect(named(runSwift(corpus))).toEqual(web), 180_000)
    it.runIf(canRunKotlin())(`Kotlin gives what the web gives: ${name}`, () => expect(named(runKotlin(corpus))).toEqual(web), 240_000)
  }
})
