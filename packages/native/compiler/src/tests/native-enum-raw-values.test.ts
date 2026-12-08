// #4972 review: a string-literal union is a native enum, and every String position reads its RAW value. Kotlin read
// it as the entry's `.name`, which is the original string only when Kotlin can spell it as a (backticked) name: a
// value holding `. / : ; < > [ ] \` was MANGLED to `_`, so `'text/plain'`, `'/settings'` and `'v1.0'` printed
// `text_plain`, `_settings` and `v1_0` on the JVM (main, which kept such values as Strings, printed them right). An
// empty-string value dropped the whole union (every annotation naming it failed to resolve), and two values that
// mangle alike (`'a.b' | 'a_b'`) declared the same entry twice.
//
// Now both targets declare the original string as the raw value (`case text_plain = "text/plain"` /
// `text_plain("text/plain")`, `@SerialName` where the name differs) and read THAT. The entry name is only a name:
// a plain identifier, unique within the union. This table runs every kind of value through every String position,
// compiled AND RUN with swiftc and kotlinc + java, and compares each printed string with the web's.
import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { enumCaseNames, kotlinEnumEntryDeclaration } from '../identifier-safety'
import { kotlinStr } from '../string-literals'

const VALUES = [
  'plain', 'list-view', 'has space', '2x', 'class', 'init', 'text/plain', 'v1.0', '/settings', 'a:b', 'café', '$x', '', 'a.b', 'a_b',
]

const lit = (v: string): string => `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

const HEADER = `type V = ${VALUES.map(lit).join(' | ')}
type Req = { mode: V }
function send(q: string): string { return 'q=' + q }
function show(m: V): string { return 'v=' + m }
`

// One function per value and String position: the value is a `V` (an annotated const, or a `V` parameter).
const POSITIONS: [string, (v: string) => string][] = [
  ['concat', (v) => `const m: V = ${v}; return '<' + m + '>'`],
  ['template', (v) => `const m: V = ${v}; return \`[\${m}]\``],
  ['param', (v) => `const m: V = ${v}; return send(m)`],
  ['String', (v) => `const m: V = ${v}; return String(m)`],
  ['length', (v) => `const m: V = ${v}; return String(m.length)`],
  ['upper', (v) => `const m: V = ${v}; return m.toUpperCase()`],
  ['let', (v) => `const m: V = ${v}; const s: string = m; return s`],
  ['cmp_string', (v) => `const m: V = ${v}; const s: string = ${v}; return m === s ? 'eq' : 'ne'`],
  ['cmp_literal', (v) => `const m: V = ${v}; return m === ${v} ? 'y' : 'n'`],
  ['ternary', (v) => `const m: V = ${v}; const s: string = m === '' ? 'none' : m; return s`],
  ['enum_param', (v) => `return show(${v})`],
  ['map_key', (v) => `const m: V = ${v}; const r: Record<string, number> = { ${VALUES.map((k, i) => `${lit(k)}: ${i}`).join(', ')} }; return String(r[m] ?? -1)`],
]

const CORPUS =
  HEADER +
  POSITIONS.flatMap(([pos, body]) => VALUES.map((v, i) => `export function c_${pos}_${i}(): string { ${body(lit(v))} }`)).join('\n') +
  '\n'

// JSON: the wire value is the original string, both ways.
const JSON_CORPUS =
  HEADER +
  VALUES.flatMap((v, i) => [
    `export function c_stringify_${i}(): string { const r: Req = { mode: ${lit(v)} }; return JSON.stringify(r) }`,
    `export function c_parse_${i}(): string { try { const r = JSON.parse(${lit(JSON.stringify({ mode: v }))}) as Req; return 'm=' + r.mode } catch { return 'err' } }`,
    `export function c_roundtrip_${i}(): string { try { const r: Req = { mode: ${lit(v)} }; const back = JSON.parse(JSON.stringify(r)) as Req; return back.mode === r.mode ? 'same ' + back.mode : 'differs' } catch { return 'err' } }`,
  ]).join('\n') +
  '\n'

describe('every union value reads as its original string in every String position (executed on both targets)', () => {
  const web = runWeb(CORPUS)
  const names = caseNames(CORPUS)

  it('the web prints the values themselves', () => {
    expect(web.slice(0, VALUES.length)).toEqual(VALUES.map((v) => `<${v}>`))
    expect(web).not.toContain('<THROW')
  })

  it('emits no warning on either target', () => {
    expect(emitCorpus(CORPUS, 'swift').warnings).toEqual([])
    expect(emitCorpus(CORPUS, 'kotlin').warnings).toEqual([])
  })

  it.runIf(canRunSwift())('Swift prints exactly what the web prints', () => {
    expect(mismatches(names, web, runSwift(CORPUS))).toEqual([])
  }, 300_000)

  it.runIf(canRunKotlinLite())('Kotlin prints exactly what the web prints', () => {
    expect(mismatches(names, web, runKotlinLite(CORPUS))).toEqual([])
  }, 300_000)
})

describe('JSON carries the original string, out and back', () => {
  const web = runWeb(JSON_CORPUS)
  const names = caseNames(JSON_CORPUS)

  it('the web round-trips every value', () => {
    expect(web.filter((_, i) => names[i]!.startsWith('c_roundtrip_'))).toEqual(VALUES.map((v) => `same ${v}`))
  })

  it.runIf(canRunSwift())('Swift encodes and decodes exactly what the web does', () => {
    expect(mismatches(names, web, runSwift(JSON_CORPUS))).toEqual([])
  }, 300_000)

  it.runIf(canRunKotlin())('Kotlin (real kotlinx-serialization) encodes and decodes exactly what the web does', () => {
    expect(mismatches(names, web, runKotlin(JSON_CORPUS))).toEqual([])
  }, 300_000)
})

// 0.55 and earlier named an entry Kotlin could not backtick by a MANGLED identifier (`text/plain` → `text_plain`), and
// kotlinx wrote that name into JSON and `useStorage`, whose decode resets an undecodable value to its default (a whole
// `List<Struct>` holding one too). The entry now writes the original string (`@SerialName`) and still READS the old
// name (`@JsonNames`), so data an older build stored survives the upgrade. Kotlin only: Swift always wrote the raw value.
describe('data written by 0.55 (the mangled entry name) still decodes on Android', () => {
  const LEGACY = `type V = 'plain' | 'text/plain' | 'v1.0' | '/settings' | 'a:b' | 'list-view'
type Req = { mode: V }
export function c_one(): string { try { const r = JSON.parse('{"mode":"text_plain"}') as Req; return 'm=' + r.mode } catch { return 'err' } }
export function c_list(): string { try { const r = JSON.parse('[{"mode":"v1_0"},{"mode":"_settings"},{"mode":"a_b"},{"mode":"list-view"}]') as Req[]; return r.map((x) => x.mode).join(',') } catch { return 'err' } }
export function c_new(): string { try { const r = JSON.parse('{"mode":"text/plain"}') as Req; return 'm=' + r.mode } catch { return 'err' } }
export function c_writes(): string { const r: Req[] = [{ mode: 'text/plain' }, { mode: 'v1.0' }]; return JSON.stringify(r) }
`

  it.runIf(canRunKotlin())('reads the old name and the original string, writes the original string (real kotlinx-serialization)', () => {
    expect(runKotlin(LEGACY)).toEqual([
      'm=text/plain',
      'v1.0,/settings,a:b,list-view',
      'm=text/plain',
      '[{"mode":"text/plain"},{"mode":"v1.0"}]',
    ])
  }, 300_000)
})

describe('the declarations', () => {
  it('Kotlin declares the raw value, reads it as toString, and names the wire value where the entry name differs', () => {
    const code = emitCorpus(HEADER, 'kotlin').code
    expect(code).toContain(
      '@OptIn(ExperimentalSerializationApi::class)\n@Serializable\nenum class V(val rawValue: String) { `plain`("plain"), @SerialName("list-view") `listView`("list-view"),',
    )
    // A value 0.55 stored under its mangled entry name still reads that name (see "data written by 0.55" below).
    expect(code).toContain('@SerialName("text/plain") @JsonNames("text_plain") `text_plain`("text/plain")')
    expect(code).toContain('@SerialName("") `empty`("")')
    expect(code).toContain('@SerialName("\\$x") `_x`("\\$x")')
    expect(code).toContain('`class`("class"), `init`("init")')
    expect(code).toContain('; override fun toString(): String = this.rawValue }')
    // Every entry name is an identifier, declared backticked: no backticked string a toolchain may reject.
    const enumLine = code.split('\n').find((l) => l.startsWith('enum class V('))!
    const names = enumCaseNames(VALUES, 'kotlin')
    for (const v of VALUES) {
      expect(names.get(v)).toMatch(/^(`[A-Za-z_]\w*`|[A-Za-z_]\w*)$/)
      expect(enumLine).toContain(`${kotlinEnumEntryDeclaration(names.get(v)!)}(${kotlinStr(v)})`)
    }
  })

  it('a union of plain identifiers only adds the raw value (no @Serializable, no @SerialName)', () => {
    const code = emitCorpus(`type F = 'all' | 'active' | 'done'\nexport function c_f(): string { const f: F = 'all'; return '' + f }\n`, 'kotlin').code
    expect(code).toContain('enum class F(val rawValue: String) { `all`("all"), `active`("active"), `done`("done"); override fun toString(): String = this.rawValue }')
    expect(code).not.toContain('@Serializable\nenum')
  })

  it('Swift keeps the raw value and gives the empty string and colliding values distinct case names', () => {
    const code = emitCorpus(HEADER, 'swift').code
    expect(code).toContain('empty = ""')
    expect(code).toContain('a_b_2 = "a:b"')
    expect(code).toContain('a_b_3 = "a.b", a_b\n')
  })

  it('names are unique within a union, and a value that is its own name keeps it', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const names = enumCaseNames(['a.b', 'a_b', 'a:b', '', 'empty', '-'], target)
      expect(Object.fromEntries(names)).toEqual({ 'a.b': 'a_b_2', a_b: 'a_b', 'a:b': 'a_b_3', '': 'empty_2', empty: 'empty', '-': '_empty' })
    }
  })
})
