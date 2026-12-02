// A string-literal union inside the two field shapes #4923 / #4924 taught the native targets: a NULLABLE field
// (`V | null`, `V?`) and a MAP (`Record<string, V>`, `[String: V]` / `Map<String, V>`). Both meet the enum lowering
// (#4989: the union is an enum whose raw value is the original string, an enum-typed position converts a String
// through one funnel, Kotlin names the wire value with `@SerialName`). Each value below is chosen so the enum name
// differs from the string (`text/plain`, `list-view`), so a field that wrote the entry NAME instead of the raw value
// would show up as `text_plain` / `listView` in the printed JSON. Compiled AND run with swiftc and kotlinc (real
// kotlinx-serialization for the JSON lines), and compared with the web. A null field is checked through a round trip,
// not its written JSON: natively an absent optional is omitted (`{"tags":…}`) where the web writes `"m":null`, for
// every optional field, enum or not; both read back as null.
import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'

const CORPUS = `type V = 'plain' | 'text/plain' | 'list-view'
type Box = { m: V | null; tags: Record<string, V> }
function box(s: V | null, t: V): Box { return { m: s, tags: { k: t } } }
function fromWire(s: string): Box { return { m: s as V, tags: { k: s as V } } }
export function c_write(): string { const b: Box = { m: 'text/plain', tags: { k: 'list-view' } }; return JSON.stringify(b) }
export function c_null_roundtrip(): string { try { const b: Box = { m: null, tags: { k: 'plain' } }; const back = JSON.parse(JSON.stringify(b)) as Box; return (back.m === null ? 'null' : 'set') + ',' + back.tags['k'] } catch { return 'err' } }
export function c_funnel(): string { const raw: string = ['text', 'plain'].join('/'); return JSON.stringify(fromWire(raw)) }
export function c_write_param(): string { return JSON.stringify(box('list-view', 'text/plain')) }
export function c_read(): string { try { const b = JSON.parse('{"m":"text/plain","tags":{"k":"list-view"}}') as Box; return (b.m ?? 'none') + ',' + b.tags['k'] } catch { return 'err' } }
export function c_read_null(): string { try { const b = JSON.parse('{"m":null,"tags":{"k":"plain"}}') as Box; return (b.m === null ? 'null' : 'set') + ',' + b.tags['k'] } catch { return 'err' } }
export function c_roundtrip(): string { try { const b: Box = { m: 'list-view', tags: { k: 'text/plain' } }; const back = JSON.parse(JSON.stringify(b)) as Box; return back.m === b.m && back.tags['k'] === b.tags['k'] ? 'same ' + JSON.stringify(back) : 'differs' } catch { return 'err' } }
export function c_missing(): string { const r: Record<string, string> = { a: 'x' }; return r['a'] + ',' + r['b'] + ',' + box(null, 'plain').tags['zz'] }
export function c_compare(): string { const b = box('text/plain', 'plain'); return b.m === 'text/plain' && b.tags['k'] === 'plain' ? 'eq' : 'ne' }
`

describe('a string union in a nullable field and as a map value (#4923 / #4924 × #4989)', () => {
  const web = runWeb(CORPUS)
  const names = caseNames(CORPUS)

  it('the web prints the original strings', () => {
    expect(web).toEqual([
      '{"m":"text/plain","tags":{"k":"list-view"}}',
      'null,plain',
      '{"m":"text/plain","tags":{"k":"text/plain"}}',
      '{"m":"list-view","tags":{"k":"text/plain"}}',
      'text/plain,list-view',
      'null,plain',
      'same {"m":"list-view","tags":{"k":"text/plain"}}',
      'x,undefined,undefined',
      'eq',
    ])
  })

  it('declares the field as the optional enum and the map with enum values, with no warning', () => {
    const swift = emitCorpus(CORPUS, 'swift')
    const kotlin = emitCorpus(CORPUS, 'kotlin')
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
    expect(swift.code).toMatch(/var m: V\?/)
    expect(swift.code).toMatch(/var tags: PyreonMap<String, V>/)
    expect(kotlin.code).toMatch(/var m: V\?/)
    expect(kotlin.code).toMatch(/var tags: MutableMap<String, V>/)
    // The wire value of a mangled entry is the original string.
    expect(kotlin.code).toContain('@SerialName("text/plain")')
  })

  it.runIf(canRunSwift())('Swift writes, reads and compares exactly what the web does', () => {
    expect(mismatches(names, web, runSwift(CORPUS))).toEqual([])
  }, 300_000)

  it.runIf(canRunKotlin())('Kotlin (real kotlinx-serialization) writes, reads and compares exactly what the web does', () => {
    expect(mismatches(names, web, runKotlin(CORPUS))).toEqual([])
  }, 300_000)
})
