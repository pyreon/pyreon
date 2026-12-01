// #4972 review: a string-literal union is a native enum (`enum Mode: String` / `enum class Mode`), but on the web a
// `Mode` value IS the string. Typing `const m: Mode = 'list-view'` as the enum (the #4972 fix) broke every use of `m`
// as a string that compiled on main — `'mode: ' + m`, `send(m)` with a `string` parameter, `m.toUpperCase()` — and
// `<Text>{m}</Text>` still compiled on iOS but rendered the case NAME (`listView`). The same gap already existed for
// every other enum value on main: a `signal<Mode>`, a `Mode` parameter, a prop.
//
// One rule now, at every String position, whatever made the value an enum (enum-string.ts): its raw value, the
// original string. This file holds the compatibility table (programs that compiled on main still compile AND produce
// the same text, RUN on both toolchains where the harness can run them), the positive cases, the type arguments that
// are not enums (left exactly as main emits them), and the warning for a runtime String reaching an enum position.
import { describe, expect, it } from 'vitest'
import { canRunKotlin, canRunKotlinLite, canRunSwift, emitCorpus, runKotlin, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'

// ── 1. Executed: the same functions on the web, through swiftc and through kotlinc ──
const CORPUS = `type Mode = 'list-view' | 'grid'
const DEFAULT_MODE = 'grid'
function send(q: string): string { return 'q=' + q }
function label(m: Mode): string { return m === 'grid' ? 'G' : 'L' }
function shout(m: Mode): string { return m.toUpperCase() + '!' }
function asText(m: Mode): string { return m }
export function c_concat(): string { const m: Mode = 'list-view'; return 'mode: ' + m }
export function c_concat_left(): string { const m: Mode = 'list-view'; return m + '!' }
export function c_template(): string { const m: Mode = 'list-view'; return \`mode \${m}\` }
export function c_string_param(): string { const m: Mode = 'list-view'; return send(m) }
export function c_upper(): string { const m: Mode = 'list-view'; return m.toUpperCase() }
export function c_length(): string { const m: Mode = 'list-view'; return String(m.length) }
export function c_includes(): string { const m: Mode = 'list-view'; return m.includes('-') ? 'y' : 'n' }
export function c_cmp_literal(): string { const m: Mode = 'list-view'; return m === 'list-view' ? 'yes' : 'no' }
export function c_cmp_string(): string { const m: Mode = 'list-view'; const s: string = 'list-' + 'view'; return m === s ? 'yes' : 'no' }
export function c_map_key(): string { const m: Mode = 'list-view'; const r: Record<string, number> = { 'list-view': 1, grid: 2 }; return String(r[m] ?? 0) }
export function c_String(): string { const m: Mode = 'list-view'; return String(m) }
export function c_string_let(): string { const m: Mode = 'list-view'; const s: string = m; return s }
export function c_cast(): string { const m = 'list-view' as Mode; return 'cast: ' + m + ' ' + label(m) }
export function c_enum_param(): string { const m: Mode = 'grid'; return label(m) }
export function c_module_const(): string { const m: Mode = DEFAULT_MODE; return \`\${m}:\${label(m)}\` }
export function c_param_methods(): string { return shout('list-view') }
export function c_param_return(): string { return asText('list-view') + '|' + asText('grid') }
`

describe('an enum value read as a string gives the web’s text on both targets (executed)', () => {
  const web = runWeb(CORPUS)

  it('the corpus is what it claims on the web', () => {
    expect(web).toEqual([
      'mode: list-view', 'list-view!', 'mode list-view', 'q=list-view', 'LIST-VIEW', '9', 'y', 'yes', 'yes', '1',
      'list-view', 'list-view', 'cast: list-view L', 'G', 'grid:G', 'LIST-VIEW!', 'list-view|grid',
    ])
  })

  it('emits no warning on either target', () => {
    expect(emitCorpus(CORPUS, 'swift').warnings).toEqual([])
    expect(emitCorpus(CORPUS, 'kotlin').warnings).toEqual([])
  })

  it.runIf(canRunSwift())('Swift prints exactly what the web prints', () => {
    expect(runSwift(CORPUS)).toEqual(web)
  }, 300_000)

  it.runIf(canRunKotlinLite())('Kotlin prints exactly what the web prints', () => {
    expect(runKotlinLite(CORPUS)).toEqual(web)
  }, 300_000)
})

// ── 1b. A JSON payload: an enum field is its raw string, as the web sends it ──
const JSON_CORPUS = `type Mode = 'list-view' | 'grid'
type Req = { mode: Mode; q: string }
export function c_json_typed(): string { const m: Mode = 'list-view'; const req: Req = { mode: m, q: 'a' }; return JSON.stringify(req) }
export function c_json_inline(): string { const m: Mode = 'grid'; return JSON.stringify({ mode: m }) }
export function c_json_param(): string { return enc('list-view') }
function enc(m: Mode): string { return JSON.stringify({ mode: m, n: 1 }) }
`

describe('a JSON payload carries an enum as its raw string', () => {
  const web = runWeb(JSON_CORPUS)

  it('an inline object holding an enum is a payload struct, not a tuple (which no target can encode)', () => {
    expect(web).toEqual(['{"mode":"list-view","q":"a"}', '{"mode":"grid"}', '{"mode":"list-view","n":1}'])
    expect(emitCorpus(JSON_CORPUS, 'swift').code).toContain('PyreonJSON.stringify(__Obj0(mode: m))')
    expect(emitCorpus(JSON_CORPUS, 'kotlin').code).toContain('PyreonJson.stringify(__Obj0(mode = m))')
  })

  it.runIf(canRunSwift())('Swift encodes exactly what the web sends', () => {
    expect(runSwift(JSON_CORPUS)).toEqual(web)
  }, 300_000)

  it.runIf(canRunKotlin())('Kotlin encodes exactly what the web sends', () => {
    expect(runKotlin(JSON_CORPUS)).toEqual(web)
  }, 300_000)

  // Where the kotlinx-serialization jars are absent (the run above skips), the payload must still COMPILE.
  it.runIf(isKotlincAvailable() || process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1')('Kotlin compiles the payloads', () => {
    const file = `import { Text } from '@pyreon/primitives'\n${JSON_CORPUS}\nexport function Host() { return <Text>{c_json_inline()}</Text> }\n`
    const r = validateKotlin(transform(file, { target: 'kotlin' }).code)
    expect(r.ok, r.error).toBe(true)
  }, 300_000)
})

// ── 2. Components: signals, annotated consts, casts, computeds and props in String positions ──
const COMPONENT = `import { signal, computed } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Mode = 'list-view' | 'grid'
function send(q: string): string { return 'q=' + q }
function Tag(props: { label: string }) { return <Text>{props.label}</Text> }
function Badge(props: { mode: Mode }) { return <Text>{props.mode}</Text> }
export function Screen() {
  const s = signal<Mode>('list-view')
  const m: Mode = 'list-view'
  const cast = 'grid' as Mode
  const c = computed<Mode>(() => (s() === 'grid' ? 'list-view' : 'grid'))
  const last = signal('none')
  return (
    <Stack>
      <Text>{m}</Text>
      <Text>{s()}</Text>
      <Text>{c()}</Text>
      <Text>{'mode: ' + m}</Text>
      <Text>{\`cast \${cast}\`}</Text>
      <Text>{send(s())}</Text>
      <Text>{m.toUpperCase()}</Text>
      <Tag label={s()} />
      <Tag label={c()} />
      <Badge mode={m} />
      <Badge mode="grid" />
      <Button onPress={() => s.set(cast)}>flip</Button>
      <Button onPress={() => last.set(s())}>remember</Button>
    </Stack>
  )
}
`

describe('components: every enum value renders its raw value, and the file compiles', () => {
  const swift = transform(COMPONENT, { target: 'swift' })
  const kotlin = transform(COMPONENT, { target: 'kotlin' })

  it('Swift reads the raw value in every String position (never `\\(m)`, which prints `listView`)', () => {
    for (const line of [
      'let m: Mode = .listView',
      'let cast: Mode = .grid',
      'private var c: Mode { (s == .grid ? .listView : .grid) }',
      'Text(verbatim: "\\(m.rawValue)")',
      'Text(verbatim: "\\(s.rawValue)")',
      'Text(verbatim: "\\(c.rawValue)")',
      '"mode: " + m.rawValue',
      '"cast \\(cast.rawValue)"',
      'send(s.rawValue)',
      'm.rawValue.uppercased()',
      'Tag(label: s.rawValue)',
      'Tag(label: c.rawValue)',
      'last = s.rawValue',
      's = cast',
      'Badge(mode: m)',
      'Badge(mode: .grid)',
    ]) {
      expect(swift.code).toContain(line)
    }
    expect(swift.code).toContain('Text(verbatim: "\\(mode.rawValue)")')
    expect(swift.warnings).toEqual([])
  })

  it('Kotlin reads `.rawValue` where a String is required; its interpolation prints it too (`toString()`)', () => {
    for (const line of [
      'val m = Mode.listView',
      'val cast = Mode.grid',
      '"mode: " + m.rawValue',
      'send(s.rawValue)',
      'm.rawValue.uppercase()',
      'Tag(label = s.rawValue)',
      'Tag(label = c.rawValue)',
      'last = s.rawValue',
      's = cast',
      'Badge(mode = m)',
      'Badge(mode = Mode.grid)',
    ]) {
      expect(kotlin.code).toContain(line)
    }
    expect(kotlin.warnings).toEqual([])
  })

  it.runIf(isSwiftcAvailable() || process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1')('compiles with swiftc', () => {
    const r = validateSwiftWithStubs(swift.code)
    expect(r.ok, r.error).toBe(true)
  }, 300_000)

  it.runIf(isKotlincAvailable() || process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1')('compiles with kotlinc', () => {
    const r = validateKotlin(kotlin.code)
    expect(r.ok, r.error).toBe(true)
  }, 300_000)
})

// ── 3. A type argument / cast that is NOT an enum: exactly what main emits ──
const NOT_ENUMS = `import { signal, computed } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
type Label = string
type Level = 1 | 2 | 3
type Box = { x: number }
enum Dir { Up = 'up', Down = 'down' }
enum Num { A, B }
export function S() {
  const s = signal('x')
  const n = signal(1)
  const c1 = computed<Label>(() => s() + '!')
  const c2 = computed<Level>(() => (n() > 1 ? 2 : 1))
  const c3 = computed<Dir>(() => Dir.Up)
  const c4 = computed<Num>(() => Num.B)
  const c5 = computed<Box>(() => ({ x: n() }))
  const w = 'q' as Label
  return (
    <Stack>
      <Text>{c1()}</Text>
      <Text>{String(c2())}</Text>
      <Text>{c3() === Dir.Up ? 'up' : 'down'}</Text>
      <Text>{String(c4())}</Text>
      <Text>{String(c5().x)}</Text>
      <Text>{w + c3()}</Text>
    </Stack>
  )
}
`

describe('a type argument or cast that names no enum is not applied (as on main)', () => {
  const swift = transform(NOT_ENUMS, { target: 'swift' })
  const kotlin = transform(NOT_ENUMS, { target: 'kotlin' })

  it('a String alias, a numeric union and a numeric TS enum stay inferred; a string TS enum is its enum', () => {
    for (const line of [
      'private var c1: String { s + "!" }',
      'private var c2: Int {',
      'private var c3: Dir { .up }',
      'private var c4: Int { 1 }',
      'let w = "q"',
    ]) {
      expect(swift.code).toContain(line)
    }
    expect(swift.code).not.toMatch(/: Label_\b/)
    expect(swift.code).not.toMatch(/: Level\b/)
    expect(kotlin.code).toContain('val c3 by remember { derivedStateOf { Dir.up } }')
    expect(kotlin.code).toContain('val w = "q"')
  })

  it.runIf(isSwiftcAvailable() || process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1')('compiles with swiftc', () => {
    const r = validateSwiftWithStubs(swift.code)
    expect(r.ok, r.error).toBe(true)
  }, 300_000)

  it.runIf(isKotlincAvailable() || process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1')('compiles with kotlinc', () => {
    const r = validateKotlin(kotlin.code)
    expect(r.ok, r.error).toBe(true)
  }, 300_000)
})

// ── 4. A runtime String reaching an enum position is named (its conversion is a follow-up) ──
describe('a runtime String reaching an enum position is named on both targets', () => {
  const src = (body: string, extra = ''): string => `import { signal, computed } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Mode = 'list-view' | 'grid'
function show(m: Mode): string { return m }
function Badge(props: { mode: Mode }) { return <Text>{props.mode}</Text> }
${extra}
export function S(props: { raw: string; mode: Mode }) {
  const typed = signal('grid')
  ${body}
}
`
  const RUNTIME = 'A string computed at runtime reaches'
  const named = (code: string): string[][] =>
    (['swift', 'kotlin'] as const).map((target) => transform(code, { target }).warnings.filter((w) => w.includes(RUNTIME)))

  it.each([
    ['a helper argument', 'return <Text>{show(props.raw)}</Text>', 'a parameter'],
    ['a prop', 'return <Badge mode={typed()} />', 'the prop `mode` of <Badge>'],
    ['an annotated const holding a runtime String, used as the enum', 'const m: Mode = props.raw as Mode\n  return <Text>{show(m)}</Text>', 'a parameter'],
    ['a computed<Mode> over a runtime String, used as the enum', 'const c = computed<Mode>(() => props.raw as Mode)\n  return <Badge mode={c()} />', 'the prop `mode` of <Badge>'],
    ['a signal’s .set', "const s2 = signal<Mode>('grid')\n  return <Button onPress={() => s2.set(props.raw as Mode)}>x</Button>", '`.set(…)` of an enum signal'],
  ])('%s', (_label, body, where) => {
    for (const ws of named(src(body))) {
      expect(ws).toHaveLength(1)
      expect(ws[0]).toContain(`reaches ${where}, typed \`Mode\``)
      expect(ws[0]).toContain("('list-view' | 'grid')")
    }
  })

  // The last two compiled on main (a String binding read as text) and still do: nothing to name there.
  it('stays silent for a literal, a value typed Mode, a module const naming a case, a ternary of them, and a runtime-String binding only read as text', () => {
    const body = `const a: Mode = 'grid'
  const b: Mode = props.mode
  const d: Mode = DEFAULT
  const t: Mode = props.raw as Mode
  const u = computed<Mode>(() => props.raw as Mode)
  return <Stack><Text>{t + ' ' + u()}</Text><Text>{show('grid')}</Text><Text>{show(props.mode)}</Text><Text>{show(true ? props.mode : 'grid')}</Text><Badge mode={a} /><Badge mode={b} /><Badge mode={d} /></Stack>`
    for (const ws of named(src(body, "const DEFAULT = 'grid'"))) expect(ws).toEqual([])
  })

  it.runIf(isSwiftcAvailable() || process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1')('a runtime-String binding read as text still compiles on both targets (as on main)', () => {
    const code = src("const t: Mode = props.raw as Mode\n  const u = computed<Mode>(() => props.raw as Mode)\n  return <Text>{t + ' ' + u() + typed()}</Text>")
    const sw = validateSwiftWithStubs(transform(code, { target: 'swift' }).code)
    expect(sw.ok, sw.error).toBe(true)
    const kt = validateKotlin(transform(code, { target: 'kotlin' }).code)
    expect(kt.ok, kt.error).toBe(true)
  }, 300_000)
})
