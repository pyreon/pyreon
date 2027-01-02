import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'

/**
 * Searching a text gives the web's answers on both targets: `startsWith`, `endsWith`, `includes`, `indexOf`,
 * `lastIndexOf`, `replace`, `replaceAll` and `split`, each with an empty search and, where it takes one, a position.
 *
 * JavaScript and Kotlin compare code units. Swift's own methods compare whole visible characters, so `'e\u0301'` (an `e`
 * and a combining accent) does not start with `'e'` there and is the same as `'\u00e9'`. Foundation finds no empty text.
 */
const TEXTS = ['', 'e', 'e\\u0301', '\\u00e9', 'ae\\u0301b', 'a\\u00e9b', 'abcabc', 'a\\r\\nb', '\\u0301x', 'x🙂y', '👨‍👩‍👧', '🇨🇿🇩🇪', 'K', '\\u212a', '한', '\\u1112\\u1161\\u11ab', 'a-b-c', 'aaa', '\\u00e9a-aa', 'e\\u0301🙂a-aa', '🇨🇿a-aa']
const SEARCHES = ['', 'e', '\\u0301', 'e\\u0301', '\\u00e9', 'a', 'bc', '\\r', '\\n', '🙂', '👨', '🇨🇿', '🇿🇩', 'K', '\\u212a', '한', '\\u1112', '-', 'aa']
const list = (texts: readonly string[]): string => `[${texts.map((t) => `'${t}'`).join(', ')}]`

// `each` runs a method for every text and every search. A position counts UTF-16 units, also behind an accent, an emoji
// or a flag, and may cut a character in two: the length is the web's then, and the half is not (`PyreonSlice.swift`).
const EACH = `
const TEXTS: string[] = ${list(TEXTS)}
const SEARCHES: string[] = ${list(SEARCHES)}
function shape(s: string): string { return s.length + ':' + s }
function each(answer: (t: string, s: string) => string): string { return TEXTS.map((t) => SEARCHES.map((s) => answer(t, s)).join(' ')).join('\\n') }
`

const TABLE = `${EACH}
export function c_starts_with(): string { return each((t: string, s: string) => String(t.startsWith(s))) }
export function c_ends_with(): string { return each((t: string, s: string) => String(t.endsWith(s))) }
export function c_includes(): string { return each((t: string, s: string) => String(t.includes(s))) }
export function c_index_of(): string { return each((t: string, s: string) => String(t.indexOf(s))) }
export function c_replace(): string { return each((t: string, s: string) => shape(t.replace(s, '_'))) }
export function c_split(): string { return each((t: string, s: string) => String(t.split(s).length)) }
export function c_starts_with_from(): string { return each((t: string, s: string) => String(t.startsWith(s, 1)) + String(t.startsWith(s, -1)) + String(t.startsWith(s, 99))) }
export function c_ends_with_at(): string { return each((t: string, s: string) => String(t.endsWith(s, 1)) + String(t.endsWith(s, -1)) + String(t.endsWith(s, 99))) }
export function c_includes_from(): string { return each((t: string, s: string) => String(t.includes(s, 1)) + String(t.includes(s, -1)) + String(t.includes(s, 99))) }
export function c_index_of_from(): string { return each((t: string, s: string) => String(t.indexOf(s, 1)) + ',' + String(t.indexOf(s, -1)) + ',' + String(t.indexOf(s, 99))) }
export function c_split_limit(): string { return each((t: string, s: string) => String(t.split(s, 2).length)) }
`

// An empty search cuts a character above U+FFFF in two, which a Swift `String` cannot hold, so these texts have none.
const GIVEN = `
function t(x: string): string { return x }
interface Row { name: string; note?: string }
const ROWS: Row[] = [{ name: 'Re\\u0301mi', note: 'e\\u0301' }, { name: 'Ada' }]
const PLAIN = { name: 'ab' }
`

const WRITTEN = `${GIVEN}
const MARK: string = t('[$&|$$|$1]')
export function c_empty_search_keeps_every_row(): string { return ROWS.filter((r) => r.name.toLowerCase().includes(t(''))).map((r) => r.name).join('|') }
export function c_filter_by_a_letter(): string { return ROWS.filter((r) => r.name.includes(t('e'))).map((r) => r.name).join('|') }
export function c_split_pieces(): string { return t('re\\u0301sume\\u0301').split('e').join('|') + ',' + t('a\\r\\nb').split('\\n').join('|').length }
export function c_split_a_missing_text(): string { return ROWS.map((r) => r.note?.split('').length ?? 0).join('|') + ',' + ROWS.map((r) => r.note?.split('').join('-') ?? '').join('|') }
export function c_split_a_field(): string { return PLAIN.name.split('').join('|') + ',' + [{ id: 'cd' }].map((x) => x.id.split(t('')).join('|')).join(',') }
export function c_split_by_it(): string { return ROWS.map((r) => ['x', ''].map((it) => r.note?.split(it).length ?? 0).join('|')).join(',') }
export function c_compare_with_it(): string { return ROWS.map((r) => ['a', 'z'].map((it) => r.note?.localeCompare(it) ?? 0).join('|')).join(',') }
export function c_replace_all(): string { return t('abc').replaceAll('', '-') + ',' + t('').replaceAll('', '-') + ',' + t('aaaa').replaceAll('aa', 'b') + ',' + t('e\\u0301e').replaceAll('e', 'a') }
export function c_replace_marks(): string { return t('a-b-c').replace('-', '[$&]') + ',' + t('a-b-c').replaceAll('-', "$$$'") + ',' + t('a-b-c').replaceAll('-', '$\`') + ',' + t('a-b').replace('-', '$1$') }
export function c_replace_marks_of_a_value(): string { return t('a-b-c').replace('-', MARK) + ',' + t('a-b-c').replaceAll('-', MARK) + ',' + t('ab').replaceAll('', MARK) }
export function c_replace_no_match(): string { return t('abc').replace('x', '$&') + ',' + t('abc').replaceAll('x', 'y') }
export function c_optional_receiver(): string { return ROWS.map((r) => String(r.note?.startsWith('e') ?? false) + String(r.note?.endsWith('e') ?? false) + String(r.note?.includes('\\u0301') ?? false)).join('|') }
export function c_a_list_of_texts(): string { return String(['a', 'b'].includes(t('b'))) + String(['a', 'b'].includes(t('c'))) }
`

// Calls that did not build before, on one target or on both.
const NEW = `${EACH}${GIVEN}
export function c_last_index_of(): string { return each((t: string, s: string) => String(t.lastIndexOf(s))) }
export function c_last_index_of_from(): string { return each((t: string, s: string) => String(t.lastIndexOf(s, 1)) + ',' + String(t.lastIndexOf(s, -1)) + ',' + String(t.lastIndexOf(s, 99))) }
export function c_slice_at_index(): string { return each((t: string, s: string) => t.slice(t.indexOf(s) + 1).length + ',' + t.slice(0, t.lastIndexOf(s) + 1).length + ',' + t.substring(t.indexOf(s), t.lastIndexOf(s)).length) }
export function c_last_index_of_a_value(): string { return String(t('a-b-c').lastIndexOf('-')) + ',' + String(t('a-b-c').lastIndexOf('-', 2)) + ',' + String(t('a-b-c').lastIndexOf('-', 2.9)) + ',' + String(t('a-b-c').lastIndexOf('-', 0 / 0)) }
export function c_optional_replace(): string { return ROWS.map((r) => r.note?.replace('e', 'a') ?? '-').join('|') + ',' + ROWS.map((r) => r.note?.replaceAll('e', '$&$&') ?? '-').join('|') }
`

const CORPORA = [['every text and every search', TABLE], ['as an app writes it', WRITTEN], ['did not build before', NEW]] as const

describe('a search in a text answers as on the web on both targets', () => {
  it('the rows are what they claim', () => {
    const answers = new Map(CORPORA.flatMap(([, corpus]) => { const web = runWeb(corpus); return caseNames(corpus).map((name, i) => [name, web[i]!] as const) }))
    const at = (n: string): string => answers.get(n)!
    expect(TEXTS).toHaveLength(21)
    expect('e\u0301'.startsWith('e')).toBe(true)
    expect(at('c_starts_with').split('\n')[2]!.split(' ').slice(0, 5)).toEqual(['true', 'true', 'false', 'true', 'false'])
    expect(at('c_empty_search_keeps_every_row')).toBe('Re\u0301mi|Ada')
    expect(at('c_replace_marks')).toBe("a[-]b-c,a$b-cb$cc,aaba-bc,a$1$b")
    expect(at('c_last_index_of_a_value')).toBe('3,1,1,3')
  })

  it('no warning, and nothing of Foundation that compares whole characters', () => {
    for (const [, corpus] of CORPORA) {
      expect(emitCorpus(corpus, 'kotlin').warnings).toEqual([])
      const { code, warnings } = emitCorpus(corpus, 'swift')
      expect(warnings).toEqual([])
      expect(code).not.toMatch(/hasPrefix|hasSuffix|replacingOccurrences|components\(separatedBy|range\(of/)
    }
  })

  it('Kotlin keeps its own methods where they answer as the web does', () => {
    const { code } = emitCorpus(`export function c_own(): string { const t: string = 'a-b'; return t.replace('-', '+') + t.replaceAll('-', '+') + String(t.lastIndexOf('-')) }`, 'kotlin')
    expect(code).toContain('.replaceFirst("-", "+")')
    expect(code).toContain('.replace("-", "+")')
    expect(code).toContain('.lastIndexOf("-")')
  })

  for (const [label, corpus] of CORPORA) {
    it.runIf(canRunSwift())(`Swift: ${label}`, () => {
      expect(mismatches(caseNames(corpus), runWeb(corpus), runSwift(corpus))).toEqual([])
    }, 600_000)

    it.runIf(canRunKotlin())(`Kotlin: ${label}`, () => {
      expect(mismatches(caseNames(corpus), runWeb(corpus), runKotlin(corpus))).toEqual([])
    }, 600_000)
  }
})
