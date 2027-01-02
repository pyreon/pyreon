// #5291: the array and string methods that were emitted under their web name (so neither native build compiled) now
// lower with the web's results: `splice`, ranged `fill` and `copyWithin` change a local array (or an array field of
// one) in place, `toSpliced` / `with` / `reduceRight` build their result, and `at` / `codePointAt` / `substr` /
// `lastIndexOf` / `normalize` / `toLocaleLowerCase` / `toLocaleUpperCase` read a string by UTF-16 unit as the web
// does. Each case runs on the web, on swiftc and on kotlinc against the shipped runtime files and must print the
// same text.
import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'

const CORPUS = `
type Box = { items: number[] }
export function c_str_at(): string { const s = 'abc'; return s.at(-1)! + s.at(0)! + String(s.at(9)) + String(s.at(-4)) }
export function c_code_point(): string { const s = 'a\\u00e9\\ud83d\\ude00'; return String(s.codePointAt(0)) + ',' + String(s.codePointAt(1)) + ',' + String(s.codePointAt(2)) + ',' + String(s.codePointAt(3)) + ',' + String(s.codePointAt(4)) }
export function c_substr(): string { const s = 'abcdef'; const n = 3; return s.substr(1, n) + '|' + s.substr(-2) + '|' + s.substr(2) + '|' + s.substr(9) + '|' + s.substr(1, -1) + '|' + s.substr(-9, 2) + '|' + s.substr(4, 9) }
export function c_last_index_of(): string { const s = 'abcab'; return String(s.lastIndexOf('ab')) + String(s.lastIndexOf('z')) + String(s.lastIndexOf('')) + String(s.lastIndexOf('abcabc')) }
export function c_normalize(): string { const s = 'e\\u0301'; const form = 'NFD'; return String(s.normalize().length) + String(s.normalize('NFD').length) + String('\\u00e9'.normalize(form).length) + String('\\ufb01'.normalize('NFKC').length) }
export function c_locale_case(): string { const s = 'aBc'; return s.toLocaleLowerCase() + s.toLocaleUpperCase() + 'I'.toLocaleLowerCase('en-US') + 'i'.toLocaleUpperCase('tr') }
export function c_splice_read(): string { const xs = [1, 2, 3, 4, 5]; const r = xs.splice(1, 2); return xs.join(',') + '|' + r.join(',') }
export function c_splice_insert(): string { const xs = [1, 2, 3]; xs.splice(1, 0, 9, 8); xs.splice(-1, 1); return xs.join(',') }
export function c_splice_clamped(): string { const xs = [1, 2, 3, 4]; const a = xs.splice(9, 1); const b = xs.splice(-9, 1); const c = xs.splice(1, 99); xs.splice(1); return String(a.length) + '|' + b.join(',') + '|' + c.join(',') + '|' + xs.join(',') }
export function c_splice_to_end(): string { const xs = ['a', 'b', 'c', 'd']; const tail = xs.splice(2); return xs.join('') + '|' + tail.join('') }
export function c_splice_variable(): string { const xs = [1, 2, 3, 4, 5]; const i = xs.indexOf(3); const n = 2; const v = 7; const r = xs.splice(i, n, v, v + 1, v + 2); return xs.join(',') + '|' + r.join(',') }
export function c_splice_field(): string { const b: Box = { items: [1, 2, 3, 4] }; const r = b.items.splice(1, 2, 9); b.items.splice(0, 1); return b.items.join(',') + '|' + r.join(',') }
export function c_splice_fraction(): string { const xs = [0.5, 1.5, 2.5]; xs.splice(1, 1, 4); return String(xs.length) + (xs[1]! > 3.5 ? 'y' : 'n') + xs[0]!.toFixed(1) }
export function c_to_spliced(): string { const xs = [1, 2, 3, 4]; return xs.toSpliced(1, 2, 9).join(',') + '|' + xs.toSpliced(-1).join(',') + '|' + xs.toSpliced(1, 0, 7, 8).join(',') + '|' + xs.join(',') }
export function c_with(): string { const xs = [1, 2, 3]; return xs.with(1, 9).join(',') + '|' + xs.with(-1, 7).join(',') + '|' + xs.join(',') }
export function c_with_strings(): string { const xs = ['a', 'b']; const i = 0; return xs.with(i, 'z').join('') + xs.join('') }
export function c_fill_range(): string { const xs = [1, 2, 3, 4]; xs.fill(0, 1, 3); const ys = [1, 2, 3, 4]; ys.fill(9, -2); const zs = [1, 2, 3]; zs.fill(5, 2, 1); return xs.join(',') + '|' + ys.join(',') + '|' + zs.join(',') }
export function c_fill_value(): string { const xs = [1, 2, 3, 4]; const r = xs.fill(7, 1, 2); return r.join(',') + '|' + xs.join(',') }
export function c_fill_field(): string { const b: Box = { items: [1, 2, 3] }; b.items.fill(0, 1); return b.items.join(',') }
export function c_copy_within(): string { const xs = [1, 2, 3, 4, 5]; xs.copyWithin(0, 3); const ys = [1, 2, 3, 4, 5]; ys.copyWithin(1, 0, 3); const zs = [1, 2, 3, 4, 5]; zs.copyWithin(-2, 0); const ws = [1, 2, 3]; ws.copyWithin(1); return xs.join(',') + '|' + ys.join(',') + '|' + zs.join(',') + '|' + ws.join(',') }
export function c_copy_within_field(): string { const b: Box = { items: [1, 2, 3, 4] }; b.items.copyWithin(2, 0); return b.items.join(',') }
export function c_reduce_right(): string { const xs = ['a', 'b', 'c']; const ns = [1, 2, 3]; return xs.reduceRight((acc, x) => acc + x, '') + '|' + String(ns.reduceRight((acc, n) => acc * 2 + n, 0)) + '|' + xs.reduceRight((acc, x) => acc + '-' + x) }
`

describe('array and string methods lower with the web results', () => {
  const web = runWeb(CORPUS)
  const names = caseNames(CORPUS)

  it('the web results are what JavaScript gives (the corpus is not vacuous)', () => {
    const at = (n: string) => web[names.indexOf(n)]
    expect(at('c_str_at')).toBe('caundefinedundefined')
    expect(at('c_code_point')).toBe('97,233,128512,56832,undefined')
    expect(at('c_substr')).toBe('bcd|ef|cdef|||ab|ef')
    expect(at('c_splice_clamped')).toBe('0|1|3,4|2')
    expect(at('c_copy_within')).toBe('4,5,3,4,5|1,1,2,3,5|1,2,3,1,2|1,1,2')
    expect(at('c_reduce_right')).toBe('cba|17|c-b-a')
  })

  it('nothing is refused, and the calls go through the runtime helpers', () => {
    const swift = emitCorpus(CORPUS, 'swift')
    const kotlin = emitCorpus(CORPUS, 'kotlin')
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
    expect(swift.code).toContain('let r = pyreonSplice(&xs, 1, 2)')
    expect(swift.code).toContain('pyreonFill(&xs, 0, 1, 3)')
    expect(swift.code).toContain('pyreonCopyWithin(&xs, 0, 3)')
    expect(kotlin.code).toContain('val r = pyreonSplice(xs, 1L, 2L)')
    expect(kotlin.code).toContain('pyreonAssignAll(xs, pyreonFilled(xs, 0L, 1L, 3L))')
    expect(kotlin.code).toContain('b.items = pyreonToSpliced(b.items, 0L, 1L)')
  })

  it.runIf(canRunSwift())('Swift: the web results', () => {
    expect(mismatches(names, web, runSwift(CORPUS))).toEqual([])
  }, 300_000)

  it.runIf(canRunKotlin())('Kotlin: the web results', () => {
    expect(mismatches(names, web, runKotlinLite(CORPUS))).toEqual([])
  }, 300_000)
})

describe('a receiver the function does not own stays named', () => {
  const SRC = `export function c_param(xs: number[]): string { xs.splice(0, 1); xs.copyWithin(0, 1); return xs.join(',') }`

  it('`splice` / `copyWithin` on a parameter are refused by name on both targets', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const { warnings } = emitCorpus(SRC, target)
      expect(warnings.some((w) => w.includes('`.splice()` on an array has no lowering'))).toBe(true)
      expect(warnings.some((w) => w.includes('`.copyWithin()` on an array has no lowering'))).toBe(true)
    }
  })
})
