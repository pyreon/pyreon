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
type Inner = { note: string | null }
type Kind = 'list-view' | 'grid'
type Row = {
  text: string | null
  count: number | null
  part: number | null
  on: boolean | null
  kind: Kind | null
  inner: Inner | null
  tags: string[] | null
  at: Date | null
  left?: string
  leftDate?: Date
  open: string | undefined
}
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
    expect(warnings.filter((w) => !w.includes('lowers to an INTEGER'))).toEqual([])
    expect(target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)).toMatchObject({ ok: true })
  })

  it('only a field that may be `null` is declared to write it', () => {
    const swift = emitCorpus(CORPUS, 'swift').code
    expect(swift).toContain('@PyreonNullable var text: String? = nil')
    expect(swift).toContain('@PyreonNullableISODate var at: Double? = nil')
    expect(swift).toContain('\n  var left: String? = nil')
    expect(swift).toContain('@PyreonOptionalISODate var leftDate: Double? = nil')
    expect(swift).toContain('\n  var open: String? = nil')
    const kotlin = emitCorpus(CORPUS, 'kotlin').code
    expect(kotlin).toContain('@EncodeDefault var text: String? = null')
    expect(kotlin).toContain('@EncodeDefault @Serializable(with = PyreonDateSerializer::class) var at: Double? = null')
    expect(kotlin).toContain(', var left: String? = null')
  })

  it.each(['swift', 'kotlin'] as const)('%s names a field that may be `null` and may be left out', (target) => {
    expect(emitCorpus(EITHER, target).warnings.join('\n')).toContain('writes `M.m`, which may be `null` and may be left out')
  })

  it.runIf(canRunSwift())('Swift writes the bytes of the web', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlin())('Kotlin writes the bytes of the web', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlin(CORPUS))).toEqual([])
  }, 600_000)
})
