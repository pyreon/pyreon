// A field that may be `null` is written into JSON as `null` on both native targets, as `JSON.stringify` writes it on the
// web, and one that may be `undefined` is left out (null-json.ts).
//
// Natively both are the one nil: a synthesized `Codable` struct and a kotlinx data class left the key out for each, so a
// server, a stored value or a web view got other bytes than from the web. The declared type of the field decides now. The
// corpus runs through the real `JSON.stringify`, swiftc and kotlinc with the real kotlinx-serialization.

import { describe, expect, it } from 'vitest'
import { validateKotlin, validateSwiftWithStubs } from '../validate'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'

const CORPUS = `
type Int = number
type Double = number
type Inner = { note: string | null }
type Kind = 'list-view' | 'grid'
type Row = {
  text: string | null
  count: Int | null
  part: Double | null
  on: boolean | null
  kind: Kind | null
  inner: Inner | null
  tags: string[] | null
  at: Date | null
  left?: string
  leftDate?: Date
  open: string | undefined
}
type Mark = { kind: 'dot'; note: string | null } | { kind: 'line'; note: string | null; to: Int }
type Outer = { first: Inner; rest: Inner[]; byKey: Record<string, Inner>; nums: (number | null)[] }
const EMPTY: Row = { text: null, count: null, part: null, on: null, kind: null, inner: null, tags: null, at: null, open: undefined }
const FULL: Row = { text: 'x', count: 2, part: 1.5, on: false, kind: 'list-view', inner: { note: null }, tags: ['a'], at: new Date(Date.UTC(2024, 0, 2)), left: 'l', leftDate: new Date(Date.UTC(2024, 0, 3)), open: 'o' }
function readRow(text: string): Row { try { return JSON.parse(text) as Row } catch { return FULL } }
function pick(n: number): number | null { return n > 0 ? n : null }
function find(n: number): number | undefined { return n > 0 ? n : undefined }
export function c_all_null(): string { return JSON.stringify(EMPTY) }
export function c_all_there(): string { return JSON.stringify(FULL) }
export function c_nested(): string { const o: Outer = { first: { note: null }, rest: [{ note: null }, { note: 'x' }], byKey: { a: { note: null } }, nums: [1, null] }; return JSON.stringify(o) }
export function c_written_later(): string { const i: Inner = { note: 'x' }; i.note = null; return JSON.stringify(i) }
export function c_copied(): string { return JSON.stringify({ ...FULL, text: null, tags: null }) }
export function c_read_back(): string { return JSON.stringify(readRow(JSON.stringify(EMPTY))) }
export function c_read_back_full(): string { return JSON.stringify(readRow(JSON.stringify(FULL))) }
export function c_literal(): string { return JSON.stringify({ m: null, k: 1 }) }
export function c_literal_undefined(): string { return JSON.stringify({ m: undefined, k: 1 }) }
export function c_literal_nested(): string { return JSON.stringify({ a: { b: null }, l: [{ c: null }, { c: null }] }) }
export function c_literal_beside_a_value(): string { return JSON.stringify([{ c: null, n: 1, on: true }, { c: 'x', n: null, on: null }]) }
export function c_literal_beside_a_value_inside(): string { return JSON.stringify({ l: [{ a: { b: null } }, { a: { b: 'x' } }] }) }
export function c_literal_left_out_of_each(): string { return JSON.stringify([{ c: undefined, k: 1 }, { k: 2 }]) }
export function c_union_of_objects(): string { const ms: Mark[] = [{ kind: 'dot', note: null }, { kind: 'line', note: 'x', to: 2 }]; return JSON.stringify(ms) }
export function c_literal_value_null(): string { return JSON.stringify({ v: pick(0), w: pick(3) }) }
export function c_literal_value_undefined(): string { return JSON.stringify({ v: find(0), w: find(3) }) }
`

const EITHER = `type M = { m?: string | null; k: number }\nexport function c_either(): string { const m: M = { k: 1 }; return JSON.stringify(m) }\n`

describe('null in JSON', () => {
  it('the corpus is what it claims on the web', () => {
    const web = runWeb(CORPUS)
    expect(web[0]).toBe('{"text":null,"count":null,"part":null,"on":null,"kind":null,"inner":null,"tags":null,"at":null}')
    expect(web[7]).toBe('{"m":null,"k":1}')
    expect(web[8]).toBe('{"k":1}')
  })

  it.each(['swift', 'kotlin'] as const)('%s builds without a warning', (target) => {
    const { code, warnings } = emitCorpus(CORPUS, target)
    expect(warnings).toEqual([])
    expect(target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)).toMatchObject({ ok: true })
  })

  it('only a field that may be `null` is declared to write it', () => {
    const swift = emitCorpus(CORPUS, 'swift').code
    expect(swift).toContain('@PyreonNullable var text: String? = nil')
    expect(swift).toContain('@PyreonNullableISODate var at: Double? = nil')
    expect(swift).toContain('\n  var left: String? = nil')
    expect(swift).toContain('@PyreonOptionalISODate var leftDate: Double? = nil')
    expect(swift).toContain('\n  var `open`: String? = nil')
    const kotlin = emitCorpus(CORPUS, 'kotlin').code
    expect(kotlin).toContain('@EncodeDefault var text: String? = null')
    expect(kotlin).toContain('@EncodeDefault @Serializable(with = PyreonDateSerializer::class) var at: Double? = null')
    expect(kotlin).toContain(', var left: String? = null')
  })

  it.each(['swift', 'kotlin'] as const)('%s names a field that may be `null` and may be left out', (target) => {
    expect(emitCorpus(EITHER, target).warnings.join('\n')).toContain('writes `M.m`, which may be `null` and may be left out')
  })

  // The struct of a union has the fields of all its members: here the nil of `note` is `null` or no such field.
  const UNION = `type Mark = { kind: 'dot'; note: string | null } | { kind: 'line'; to: number }\n`

  it.each([
    ['a member of a union has the field and another does not', `${UNION}export function c_mark(m: Mark): string { return JSON.stringify(m) }`, '`JSON.stringify(…)` writes `Mark.note`'],
    ['the data of a WebView', `type M = { m?: string | null }\nexport function App(props: { m: M }) { return <WebView html="<p>x</p>" data={props.m} /> }`, '`<WebView data>` writes `M.m`'],
    ['a `null` beside a value that is no literal', "export function c_row(name: string): string { return JSON.stringify([{ c: null }, { c: name }]) }", 'object literal { c }'],
    ['a `null` beside values of two types', "export function c_row(): string { return JSON.stringify([{ c: null }, { c: 'x' }, { c: 1 }]) }", 'object literal { c }'],
    ['an object with nothing but `undefined`', 'export function c_none(): string { return JSON.stringify({ m: undefined }) }', 'object literal { m }'],
  ])('what cannot be written as on the web is named: %s', (_name, source, message) => {
    for (const target of ['swift', 'kotlin'] as const) expect(emitCorpus(source, target).warnings.join('\n')).toContain(message)
  })

  it('a schema says which of its fields may be `null`', () => {
    const { code } = emitCorpus("import { s } from '@pyreon/validate'\nconst user = s.object({ nick: s.string().nullable(), both: s.string().nullish(), left: s.string().optional() })\n", 'swift')
    expect(code).toContain('@PyreonNullable var nick: String? = nil')
    expect(code).toContain('\n    var both: String? = nil')
    expect(code).toContain('\n    var left: String? = nil')
  })

  it.runIf(canRunSwift())('Swift writes the bytes of the web', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlin())('Kotlin writes the bytes of the web', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlin(CORPUS))).toEqual([])
  }, 600_000)
})
