// #4972 review: a string-literal union is a native enum (`enum Mode: String` / `enum class Mode`), but on the web a
// `Mode` value IS the string. Wherever an enum VALUE (a `signal<Mode>`, a `Mode` parameter, a prop, a struct field) is
// read as a String it reads its raw value, the original string (enum-string.ts): on main a text child rendered the
// case NAME on iOS (`listView`) and `'mode: ' + s()` / `send(s())` did not compile. A binding annotated with the union
// (`const m: Mode = 'list-view'`, `'x' as Mode`, `computed<Mode>`) is NOT an enum value: it stays the String it is on
// main, and becomes the case only where an enum-typed position needs one (`native-enum-holder-matrix.test.ts`).
//
// This file holds the executed compatibility table (programs that compiled on main still compile AND produce the same
// text, RUN on both toolchains where the harness can run them), the component cases, the type arguments that are not
// enums (left exactly as main emits them), and a runtime String reaching an enum position (looked up by raw value).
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

// ── 1a. A list of enum values: its text is its raw values, joined ──
const LIST_CORPUS = `type Mode = 'list-view' | 'grid'
function joined(xs: Mode[]): string { return xs.join(' / ') }
function template(xs: Mode[]): string { return \`all: \${xs}\` }
function text(xs: Mode[]): string { return String(xs) }
function some(xs: (Mode | undefined)[]): string { return xs.join('-') }
export function c_list_join(): string { return joined(['list-view', 'grid']) }
export function c_list_template(): string { return template(['grid', 'list-view']) }
export function c_list_String(): string { return text(['list-view']) }
export function c_list_absent(): string { return some(['list-view', undefined, 'grid']) }
`

describe('a list of enum values reads as the web’s text on both targets (executed)', () => {
  const web = runWeb(LIST_CORPUS)

  it('the corpus is what it claims on the web', () => {
    expect(web).toEqual(['list-view / grid', 'all: grid,list-view', 'list-view', 'list-view--grid'])
  })

  it.runIf(canRunSwift())('Swift prints exactly what the web prints', () => {
    expect(runSwift(LIST_CORPUS)).toEqual(web)
  }, 300_000)

  it.runIf(canRunKotlinLite())('Kotlin prints exactly what the web prints', () => {
    expect(runKotlinLite(LIST_CORPUS)).toEqual(web)
  }, 300_000)

  it('a signal of a list in a text child reads the raw values on iOS', () => {
    const { code } = transform(
      `type Mode = 'list-view' | 'grid'\nexport function App() { const xs = signal<Mode[]>(['list-view']); return <Text>{\`all: \${xs()}\`}</Text> }`,
      { target: 'swift' },
    )
    expect(code).toContain('xs.map { $0.rawValue }.joined(separator: ",")')
  })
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
    expect(emitCorpus(JSON_CORPUS, 'swift').code).toContain('PyreonJSON.stringify(__Obj1(mode: m, n: 1))')
    expect(emitCorpus(JSON_CORPUS, 'kotlin').code).toContain('PyreonJson.stringify(__Obj1(mode = m, n = 1L))')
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

  it('Swift reads an enum value\'s raw value in every String position (never `\\(s)`, which prints `listView`)', () => {
    for (const line of [
      // Annotated bindings and a `computed<Mode>` stay the Strings they are on main.
      'let m = "list-view"',
      'let cast = "grid"',
      'private var c: String { (s == .grid ? "list-view" : "grid") }',
      'Text(verbatim: "\\(s.rawValue)")',
      'Text(verbatim: "\\(m)")',
      'send(s.rawValue)',
      'Tag(label: s.rawValue)',
      'last = s.rawValue',
      // A String into an enum position is looked up by its raw value; a case literal is the case.
      's = (Mode(rawValue: cast) ?? Mode.listView)',
      'Badge(mode: (Mode(rawValue: m) ?? Mode.listView))',
      'Badge(mode: .grid)',
    ]) {
      expect(swift.code).toContain(line)
    }
    expect(swift.code).toContain('Text(verbatim: "\\(mode.rawValue)")')
    expect(swift.warnings).toEqual([])
  })

  it('Kotlin reads `.rawValue` where a String is required; its interpolation prints it too (`toString()`)', () => {
    const lookup = (x: string): string => `(${x}).let { pyreonRaw -> Mode.entries.firstOrNull { it.rawValue == pyreonRaw } ?: Mode.listView }`
    for (const line of [
      'val m = "list-view"',
      'val cast = "grid"',
      'send(s.rawValue)',
      'Tag(label = s.rawValue)',
      'last = s.rawValue',
      `s = ${lookup('cast')}`,
      `Badge(mode = ${lookup('m')})`,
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

describe('a type argument or cast is not applied to a binding (as on main)', () => {
  const swift = transform(NOT_ENUMS, { target: 'swift' })
  const kotlin = transform(NOT_ENUMS, { target: 'kotlin' })

  it('a String alias, a numeric union, a numeric and a string TS enum: every computed stays inferred from its value', () => {
    for (const line of [
      'private var c1: String { s + "!" }',
      'private var c2: Int {',
      'private var c3: String { "up" }',
      'private var c4: Int { 1 }',
      'let w = "q"',
    ]) {
      expect(swift.code).toContain(line)
    }
    expect(swift.code).not.toMatch(/: Label_\b/)
    expect(swift.code).not.toMatch(/: Level\b/)
    expect(kotlin.code).toContain('val c3 by remember { derivedStateOf { "up" } }')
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

// ── 4. A runtime String reaching an enum position is looked up by its raw value, silently and compiling ──
describe('a runtime String reaching an enum position is converted on both targets', () => {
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
  it.each<[string, string, string[], string]>([
    ['a helper argument', 'return <Text>{show(props.raw)}</Text>', ['show((Mode(rawValue: raw) ?? Mode.listView))', 'show((raw).let { pyreonRaw ->'], ''],
    ['a prop', 'return <Badge mode={typed()} />', ['Badge(mode: (Mode(rawValue: typed) ?? Mode.listView))', 'Badge(mode = (typed).let { pyreonRaw ->'], ''],
    ['an annotated const holding a runtime String', 'const m: Mode = props.raw as Mode\n  return <Text>{show(m)}</Text>', ['show((Mode(rawValue: m) ?? Mode.listView))', 'show((m).let { pyreonRaw ->'], ''],
    ['a computed<Mode> over a runtime String', 'const c = computed<Mode>(() => props.raw as Mode)\n  return <Badge mode={c()} />', ['Badge(mode: (Mode(rawValue: c) ?? Mode.listView))', 'Badge(mode = (c).let { pyreonRaw ->'], ''],
    ['a signal’s .set', "const s2 = signal<Mode>('grid')\n  return <Button onPress={() => s2.set(props.raw as Mode)}>x</Button>", ['s2 = (Mode(rawValue: raw) ?? Mode.listView)', 's2 = (raw).let { pyreonRaw ->'], ''],
    ['a module const naming a case (the case itself)', 'return <Text>{show(DEFAULT)}</Text>', ['show(.grid)', 'show(Mode.grid)'], "const DEFAULT = 'grid'"],
  ])('%s', (_label, body, [swiftLine, kotlinLine], extra) => {
    const code = src(body, extra)
    const swift = transform(code, { target: 'swift' })
    const kotlin = transform(code, { target: 'kotlin' })
    expect(swift.code).toContain(swiftLine)
    expect(kotlin.code).toContain(kotlinLine)
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
  })

  it.runIf(isSwiftcAvailable() || process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1')('every such position compiles on both targets', () => {
    const code = src(`const m: Mode = props.raw as Mode
  const c = computed<Mode>(() => props.raw as Mode)
  const s2 = signal<Mode>('grid')
  return <Stack><Text>{show(props.raw) + show(m) + c() + m + typed()}</Text><Badge mode={typed()} /><Badge mode={c()} /><Button onPress={() => s2.set(props.raw as Mode)}>x</Button></Stack>`)
    const sw = validateSwiftWithStubs(transform(code, { target: 'swift' }).code)
    expect(sw.ok, sw.error).toBe(true)
    const kt = validateKotlin(transform(code, { target: 'kotlin' }).code)
    expect(kt.ok, kt.error).toBe(true)
  }, 300_000)
})
