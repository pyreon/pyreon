import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'

/**
 * `concat` decides per argument whether it is appended element by element or as one element, keeps each argument's own
 * parentheses, and keeps the source's `?.`; a method lowered to a call AROUND its receiver (`pyreonPadStart(recv, …)`,
 * `recv + x`) keeps the optional chain it was written in, and so does the link after it (#5291).
 */
const HELPERS = `
type Mode = 'on' | 'off'
type Item = { n: number; s: string; xs: number[]; mode: Mode }
function item(ok: boolean): Item | undefined { return ok ? { n: 1, s: 'ab', xs: [1, 2], mode: 'on' } : undefined }
function text(n: number): string | undefined { return n > 0 ? 'a' : undefined }
function list(n: number): number[] | undefined { return n > 0 ? [n] : undefined }
`

const CORPUS = `${HELPERS}
export function c_set_spread(): string { const a = [1]; const s = new Set([4]); return a.concat([...s]).join(',') }
export function c_array_literal(): string { const a = [1]; return a.concat([2, 3], [4]).join(',') }
export function c_empty_literal(): string { const a = [1]; return a.concat([]).join(',') + '|' + a.concat([], [2]).join(',') }
export function c_element_and_array(): string { const a = [1]; const b = [2, 3]; return a.concat(b, 4, b).join(',') }
export function c_nested_element(): string { const rows = [[1], [2]]; const more = [[3]]; return String(rows.concat(more).length) + String(rows.concat([[4], [5]]).length) }
export function c_ternary_arrays(): string { const a = [1]; const f = a.length > 0; return a.concat(f ? [8] : [9], [3]).join(',') + '|' + a.concat(f ? 8 : 9, 3).join(',') }
export function c_ternary_one_array(): string { const a = [1]; const f = a.length > 5; return a.concat(f ? [8] : [9]).join(',') }
export function c_ternary_strings(): string { const s = 'a'; const f = s.length > 0; return s.concat(f ? 'y' : 'n', 'z') + '|' + s.concat(f ? 'y' : 'n') }
export function c_nullish_argument(): string { const s = 'a'; const a = [1]; return s.concat(text(0) ?? 'n', 'z') + '|' + a.concat(list(0) ?? [7], [8]).join(',') }
export function c_optional_string(): string { const r = text(0)?.concat('x'); const t = text(1)?.concat('x', 'y'); return (r ?? 'u') + '|' + (t ?? 'u') }
export function c_optional_array(): string { const r = list(0)?.concat(3, [4]); const t = list(1)?.concat(3, [4]); return String(r === undefined) + '|' + String(t?.length ?? -1) }
export function c_list_after_optional_call(): string { const a = list(2)?.concat(3, [4]); const b = list(2)?.map((x) => x + 1); const c = list(0)?.toSorted((x, y) => x - y); return (a ?? []).join(',') + '|' + (b ?? []).join(',') + '|' + (c ?? [9]).join(',') }
export function c_optional_link_after(): string { const a = text(1)?.concat('x').length; const b = text(0)?.concat('x').length; const c = list(1)?.concat(3).length; return String(a ?? -1) + ',' + String(b ?? -1) + ',' + String(c ?? -1) }
export function c_optional_call_after(): string { const a = text(1)?.concat('x').toUpperCase(); const b = text(0)?.concat('x').toUpperCase(); return (a ?? 'u') + (b ?? 'u') }
export function c_chain_before(): string { const u = item(true); const v = item(false); return (u?.s.padStart(3, '-') ?? 'u') + '|' + (v?.s.padStart(3, '-') ?? 'u') + '|' + (u?.s.concat('!') ?? 'u') + '|' + (u?.s.charAt(1) ?? 'u') + '|' + (v?.s.charAt(1) ?? 'u') + '|' + (u?.s.substring(1) ?? 'u') + '|' + (u?.s.slice(1) ?? 'u') + '|' + (v?.s.slice(1) ?? 'u') }
export function c_chain_before_array(): string { const u = item(true); const v = item(false); return String((u?.xs.concat(3) ?? []).length) + '|' + String((v?.xs.concat(3) ?? []).length) + '|' + String((u?.xs.slice(1) ?? []).length) }
export function c_chain_through(): string { const u = item(true); const v = item(false); return String(u?.s.padEnd(5, 'x').length ?? -1) + ',' + String(v?.s.padEnd(5, 'x').length ?? -1) + ',' + (u?.s.slice(1).padStart(3, '0').toUpperCase() ?? 'u') }
export function c_parameter_called_it(): string { const u = item(true); return ['c', 'd'].map((it) => u?.s.concat(it) ?? 'u').join(',') + '|' + [3, 4].map((it) => u?.s.padStart(it, '-') ?? 'u').join(',') + '|' + [0, 1].map((it) => u?.s.slice(it) ?? 'u').join(',') }
export function c_string_untyped(): string { const s = 'ab'; const d = 2.5; const r: Record<string, string> = { k: 'v' }; return s.concat(d.toFixed(1)) + '|' + s.concat(r['k'] ?? '') }
export function c_string_enum(): string { const u: Item = { n: 1, s: 'ab', xs: [], mode: 'off' }; return 'm:'.concat(u.mode) + '|' + 'm:'.concat(u.mode, '!') }
export function c_string_local_function(): string { const lab = (n: number) => { return 'n' + String(n) }; const one = (n: number) => 'x' + String(n); return 's'.concat(lab(2)) + '|' + 's'.concat(one(3), '!') }
export function c_pad_smallest_length(): string { const xs: string[] = []; const width = Math.max(...xs.map((x) => x.length)); return 'ab'.padStart(width, '0') + '|' + 'ab'.padEnd(width, '0') + '|' + 'ab'.padStart(-1 / 0, '0') }
export function c_pad_optional(): string { const p: string | undefined = text(0); const o: string | undefined = text(1); return 'x'.padStart(3, p) + '|' + 'x'.padStart(3, o) + '|' + 'x'.padEnd(3, p) + '|' }
export function c_pad_enum(): string { const u: Item = { n: 1, s: 'ab', xs: [], mode: 'on' }; return 'x'.padStart(4, u.mode) }
export function c_find_index_member(): string { const us = [{ n: 5 }, { n: 6 }, { n: 7 }]; return String(us.find((u, i) => i === 1)?.n ?? -1) + ',' + String(us.findLast((u, i) => i < 2)?.n ?? -1) + ',' + String(us.findLast((u, i) => i > 9)?.n ?? -1) }
export function c_find_last_first_match(): string { const xs = [4, 8, 6, 8, 1]; return String(xs.findLast((x, i) => x === 8 && i < 3) ?? -1) + String(xs.findLast((x, i) => i >= 0) ?? -1) }
export function c_sort_set_spread(): string { const xs = [10, 9, 1, 9]; return [...new Set(xs)].sort().join(',') + '|' + [...new Set(['b', 'a', 'b'])].sort().join('') }
export function c_sort_mixed_literals(): string { const a = [2.5, 10, 1.5].sort(); const b = [10, 2.5, 1.5].sort(); const c = [3, 10, -2.5].toSorted((x, y) => x - y); return String(a[0] === 1.5) + String(a[1] === 10) + String(b[2] === 2.5) + String(c[0] === -2.5) + String(c[2] === 10) }
export function c_mixed_literals_as_receiver(): string { return String([3, 2.5].findIndex((x) => x === 2.5)) + String([3, -2.5].map((x) => x - 1)[1]) + String([3, 10, 2.5].filter((x) => x - 1 > 2).length) + String([3, 2.5].some((x) => x - 1 > 2)) + String([3, 2.5].indexOf(2.5, 0)) }
`

/** Each body is one refused call: nothing in the source says whether the argument is an array. */
const REFUSED: Record<string, string> = {
  union: `const a = [1]; return a.concat(more).join(',')`,
  unionInside: `const a = [1]; return a.concat(2, more).join(',')`,
}

describe('concat, and methods lowered around their receiver', () => {
  it('the corpus is what it claims', () => {
    const web = runWeb(CORPUS)
    const at = (n: string) => web[caseNames(CORPUS).indexOf(n)]
    expect(at('c_ternary_arrays')).toBe('1,8,3|1,8,3')
    expect(at('c_optional_string')).toBe('u|axy')
    expect(at('c_chain_before')).toBe('-ab|u|ab!|b|u|b|b|u')
    expect(at('c_pad_smallest_length')).toBe('ab|ab|ab')
    expect(at('c_pad_optional')).toBe('  x|aax|x  |')
    expect(at('c_find_index_member')).toBe('6,6,-1')
  })

  it('nothing in it is refused', () => {
    expect(emitCorpus(CORPUS, 'swift').warnings).toEqual([])
    expect(emitCorpus(CORPUS, 'kotlin').warnings).toEqual([])
  })

  it.each(Object.entries(REFUSED))('an argument that may or may not be an array is named, not guessed: %s', (_, body) => {
    const src = `export function c_refused(more: number | number[]): string { ${body} }`
    for (const target of ['swift', 'kotlin'] as const) {
      const { warnings } = emitCorpus(src, target)
      expect(warnings.filter((w) => w.includes('with an argument that may or may not be an array')), target).toHaveLength(1)
    }
  })

  it.runIf(canRunSwift())('Swift: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlinLite())('Kotlin: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlinLite(CORPUS))).toEqual([])
  }, 600_000)

  // The host is newer than the oldest iOS an app supports, so the calls themselves are checked against iOS 17: Swift
  // only warns there about an API that came later, and an app then crashes on the older system.
  it.runIf(process.platform === 'darwin' && canRunSwift())('Swift: find and findLast with an index need nothing newer than iOS 17', () => {
    const read = (call: string): string => `{ const us = [{ n: 5 }, { n: 6 }]; return String(us.${call}?.n ?? -1) }`
    const src = `export function c_find(): string ${read('find((u, i) => i === 1)')}\nexport function c_findLast(): string ${read('findLast((u, i) => i < 1)')}`
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-ios17-'))
    try {
      const file = join(dir, 'find.swift')
      writeFileSync(file, `import Foundation\n${emitCorpus(src, 'swift').code}\n`)
      const sdk = ['--sdk', 'iphonesimulator', 'swiftc', '-typecheck', '-warnings-as-errors', '-target', 'arm64-apple-ios17.0-simulator', file]
      expect(() => execFileSync('xcrun', sdk, { stdio: 'pipe' })).not.toThrow()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)
})
