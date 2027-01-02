// The type of a place reaches the function or the value written there (#5446, #5318, #5366, #5241), as in TypeScript.
//
// `fixtures/place-type-cases.ts.txt` is one module of pure logic: it runs on the web, in Swift and in Kotlin, and every
// case must give the web's text. The components below it have such functions and operators in every place a component
// has for them, and are compiled for both targets.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { canRunKotlin, canRunSwift, caseNames, emitCorpus, mismatches, runKotlin, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin, validateKotlinFiles, validateSwiftFilesWithStubs, validateSwiftWithStubs } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const CASES = readFileSync(join(__dirname, 'fixtures/place-type-cases.ts.txt'), 'utf8')
const NAMES = caseNames(CASES)

const emit = (source: string, target: Target): string => {
  const { code, warnings } = transform(source, { target })
  expect(warnings, target).toEqual([])

  return code
}

describe('functions, methods after `?.` and `&&` / `||`', () => {
  it('the web gives the answers this table is about', () => {
    const web = runWeb(CASES)
    const at = (name: string): string | undefined => web[NAMES.indexOf(name)]
    expect(at('c_callback_text')).toBe('x1')
    expect(at('c_callback_given_functions')).toBe('m1xm2x')
    expect(at('c_text_method_length')).toBe('2-1')
    expect(at('c_and_number')).toBe('0572')
    expect(at('c_called_once')).toBe('a22')
    expect(at('c_union_as_text')).toBe('grid|list-view|grid|no|yes|list-view')
    expect(at('c_mode_in_fields')).toBe('list-viewlist-viewlist-viewgrid')
    expect(at('c_missing_mode_stays_missing')).toBe('x,grid,nonetrue')
    expect(at('c_objects_of_one_shape')).toBe('e5,b2,c3,d4')
  })

  it('every case lowers without a warning', () => {
    for (const target of TARGETS) expect(emitCorpus(CASES, target).warnings, target).toEqual([])
  })

  it.runIf(canRunSwift())('Swift gives the web answers', () => {
    expect(mismatches(NAMES, runWeb(CASES), runSwift(CASES))).toEqual([])
  }, 900_000)

  it.runIf(canRunKotlin())('Kotlin gives the web answers', () => {
    expect(mismatches(NAMES, runWeb(CASES), runKotlin(CASES))).toEqual([])
  }, 900_000)
})

const HEAD = `import { effect, signal } from '@pyreon/reactivity'
import { Button, For, Stack, Text } from '@pyreon/primitives'
`

const FUNCTIONS = `${HEAD}
type Mode = 'list-view' | 'grid'
type Row = { id: number; name: string; tag?: string }
type Fmt = (n: number) => string
type Act = { label: string; run: (n: number) => void }
const FMTS: Fmt[] = [(n) => 'a' + n, () => 'b']
const BY: Record<string, Fmt> = { a: (n) => 'a' + n }
function textFor(f: (m: Mode) => string): string { return f('grid') }
export function Line(props: { row: Row; format: Fmt; onPick: (id: number, name: string) => void; onMode: (m: Mode) => void; onLabel: (m: Mode) => string; onDone?: () => void }) {
  return <Button onPress={() => { props.onPick(props.row.id, props.row.name); props.onMode('grid') }}>{props.format(props.row.id)}{props.onLabel('grid')}</Button>
}
function Wrap(props: { wrap: (make: () => string) => string }) {
  return <Text>{props.wrap(() => 'x')}</Text>
}
export function List() {
  const rows = signal<Row[]>([{ id: 1, name: 'a' }])
  const last = signal('')
  const mode = signal<Mode>('list-view')
  const how = signal<Fmt>((n) => 'a' + n)
  const chosen = signal<Fmt | undefined>(undefined)
  const all = signal<Fmt[]>([(n) => 's' + n])
  const own: Fmt[] = [(n) => 'c' + n]
  const by: Record<string, Fmt> = { x: (n) => 'x' + n }
  const acts: Act[] = [{ label: 'add', run: (n) => last.set('add' + n) }, { label: 'none', run: () => last.set('') }]
  const write: (a: string, b: number) => void = (a) => how.set((n) => a + n)
  const labelOf = (m: Mode): string => (m === 'grid' ? 'G' : 'L')

  return (
    <Stack>
      <For each={rows()} by={(row) => row.id}>
        {(row) => <Line row={row} format={(n) => 'nr ' + n} onPick={(id) => last.set('p' + id)} onMode={(m) => mode.set(m)} onLabel={(m) => m} onDone={() => last.set('')} />}
      </For>
      <Line row={rows()[0]!} format={(n) => { const size = n > 1 ? 'big' : 'small'; return size + n }} onPick={() => last.set('none')} onMode={() => mode.set('grid')} onLabel={(m) => { if (m === 'grid') { return m } return 'none' }} />
      <For each={acts} by={(act) => act.label}>{(act) => <Button onPress={() => act.run(2)}>{act.label}</Button>}</For>
      <Button onPress={() => { write('z', 1); chosen.set((n) => 'w' + n) }}>write</Button>
      <Text>{own[0]!(1) + FMTS[1]!(2) + BY['a']!(3) + by['x']!(1) + all()[0]!(4) + how()(2)}</Text>
      <Text>{chosen()?.(2)}</Text>
      <Wrap wrap={(make) => make()} />
      <Text>{textFor((m) => m)}{last()}{mode()}{labelOf('grid')}</Text>
    </Stack>
  )
}`

const OPERATORS = `${HEAD}
type Stage = '' | 'done'
type Kind = 'a' | 'b'
function say(s: string): void { console.log(s) }
export function Actions(props: { onDone?: () => void; onPick?: (n: number) => void }) {
  const on = signal(true)
  const busy = signal<boolean | undefined>(undefined)
  const name = signal('')
  const count = signal(0)
  const found = signal<string | undefined>(undefined)
  const state = signal<Stage>('')
  const kind = signal<Kind>('a')
  const go = () => {
    on() && name.set('a')
    on() || say('b')
    on() ? say('c') : name.set('d')
    found() ?? say('e')
    on() && count() > 1 && say('f')
    if (state()) state.set('')
    if (kind()) kind.set('b')
  }
  const pick = (id: number) => on() && name.set('p' + id)
  effect(() => { on() && say(name()) })

  return (
    <Stack>
      <Text>{on() && 'open'}</Text>
      <Text>{count() && 'some'}</Text>
      <Text>{found() && 'found'}</Text>
      <Text>{found() || 'none'} and {on() && 'open'}</Text>
      <Text>{state() ? 'on' : 'off'}{kind() ? 'on' : 'off'}</Text>
      {state() && <Text>done</Text>}
      <Button disabled={busy() && on()} onPress={() => on() && name.set('q')}>one</Button>
      <Button disabled={busy()} onPress={() => { count() && say('t'); go(); pick(2) }}>two</Button>
      <Button disabled={name()} onPress={() => found() && say(found()!)}>three</Button>
      <Button onPress={() => props.onDone && props.onDone()}>four</Button>
      <Button onPress={() => props.onPick && props.onPick(1)}>five</Button>
    </Stack>
  )
}`

const HANDLERS = `import { signal } from '@pyreon/reactivity'
import { Audio, Button, Field, Select, Stack, Tab, Tabs, Text, Toggle, Video, WebView } from '@pyreon/primitives'
type Mode = 'list-view' | 'grid'
type Opt = { value: Mode; label: string }
const MODES: Mode[] = ['grid', 'list-view']
function save(s: string): void { console.log(s) }
export function Pick(props: { onMode: (m: Mode) => void }) { return <Button onPress={() => props.onMode('grid')}>x</Button> }
export function Inputs(props: { onText: (s: string) => void; onMode: (m: Mode) => void; opts: Opt[] }) {
  const name = signal('')
  const count = signal(0)
  const on = signal(false)
  const mode = signal<Mode>('grid')
  const mine = (s: string) => name.set(s)

  return (
    <Stack>
      <Field value={name()} onChangeText={(v) => count.set(v ? 1 : 0)} />
      <Field value={name()} onChangeText={(v) => { const w = v || 'none'; name.set(w) }} />
      <Field value={mode()} onChangeText={(v) => mode.set(v as Mode)} />
      <Toggle value={on()} onChange={(v) => name.set('is ' + v)} />
      <Video src="a.mp4" onStatusChange={(s) => { if (s) name.set('s' + s.length) }} />
      <Audio src="a.mp3" onStatusChange={(s) => name.set(s || 'none')} />
      <WebView src="https://a.b" onMessage={(m) => name.set(m || 'none')} onError={(e) => name.set('e' + e.code)} />
      <Select value={mode()} options={MODES.map((m) => ({ value: m, label: m }))} onChange={(v) => mode.set(v as Mode)} />
      <Select value={mode()} options={props.opts} onChange={(v) => props.onMode(v as Mode)} />
      <Select value={mode()} options={[{ value: mode(), label: mode() }]} onChange={props.onText} />
      <Tabs value={mode} onChange={(v) => props.onText(v)}><Tab value="grid" label="G"><Text>a</Text></Tab><Tab value="list-view" label="L"><Text>b</Text></Tab></Tabs>
      <Tabs value={mode()} onChange={save}><Tab value="grid" label="G"><Text>a</Text></Tab></Tabs>
      <Tabs value={mode()} onChange={mine}><Tab value="grid" label="G"><Text>a</Text></Tab></Tabs>
      <Pick onMode={save} />
      <Pick onMode={mine} />
      <Pick onMode={props.onText} />
      <Pick onMode={mode.set} />
      <Pick onMode={name.set} />
      <Text>{on() ? mode() : 'none'}{name()}{count()}</Text>
    </Stack>
  )
}`

const LISTS = `${HEAD}
type Mode = 'list-view' | 'grid'
function modeOf(s: string): Mode { return s === 'g' ? 'grid' : 'list-view' }
export function Lists(props: { onModes: (ms: Mode[]) => void }) {
  const modes = signal<Mode[]>([])
  const sizes = signal<number[]>([1.5])

  return (
    <Stack>
      <Button onPress={() => modes.set(['g', 'x'].map((s) => modeOf(s)))}>one</Button>
      <Button onPress={() => modes.update((all) => all.concat(['g'].map((s) => modeOf(s))))}>two</Button>
      <Button onPress={() => props.onModes((['grid', 'list-view'] as Mode[]).filter((m) => m !== 'grid'))}>three</Button>
      <Button onPress={() => sizes.set([1, 2].filter((n) => n > 1))}>four</Button>
      <Text>{modes().join()}{sizes().join()}</Text>
    </Stack>
  )
}`

const STARTS = `import { computed, signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
type Mode = 'list-view' | 'grid'
function show(ms: Mode[]): number { return ms.length }
export function Starts() {
  const modes: Mode[] = ['list-view', 'grid']
  const chosen = signal<Mode[]>(modes)
  const first = signal(modes[0]!)
  const second = signal<Mode>(modes[1] ?? 'grid')
  const many = signal(modes.length)
  const texts = signal<string[]>(modes)
  const has = signal(modes.includes('grid'))
  const more = signal<Mode[]>([...modes, 'grid'])
  const box = signal({ all: modes, n: 1 })
  const others = computed(() => modes.filter((m) => m !== first()))
  const at = computed(() => show(modes) + modes.indexOf(first()))

  return (
    <Stack>
      <Text>{chosen().join()}{second()}{many()}{texts().join()}{has() ? 'y' : 'n'}{more().join()}{box().all.length}{others().join()}{at()}</Text>
      <Button onPress={() => box.set({ all: modes, n: 2 })}>{modes.join()}</Button>
    </Stack>
  )
}`

describe('a component with functions and operators in every place', () => {
  it('a function has the parameters and the result of its place, and is called with what the place takes', () => {
    const swift = emit(FUNCTIONS, 'swift')
    for (const text of [
      'let FMTS: [(Int) -> String] = [{ n in "a" + String(n) }, { _ in "b" }]', 'f(.grid)', 'onMode(.grid)', 'format: { n in "nr " + String(n) }', 'onPick: { id, _ in last = "p" + String(id) }', 'onLabel: { m in m.rawValue }',
      'run: { n in last = "add" + String(n) }', 'labelOf(.grid)', 'textFor({ m in m.rawValue })', 'chosen = { n in "w" + String(n) }', 'wrap: { make in make() }',
    ]) expect(swift).toContain(text)
    const kotlin = emit(FUNCTIONS, 'kotlin')
    for (const text of [
      'val FMTS: List<(Long) -> String> = listOf({ n -> "a" + (n).toString() }, { _ -> "b" })', 'f(Mode.grid)', 'onMode(Mode.grid)', 'format = { n -> "nr " + (n).toString() }',
      'onPick = { id, _ -> last = "p" + (id).toString() }', 'onLabel = { m -> m.rawValue }', 'run = { n -> last = "add" + (n).toString() }', 'labelOf(Mode.grid)', 'textFor({ m -> m.rawValue })', 'chosen = { n -> "w" + (n).toString() }', 'wrap = { make -> make() }',
    ]) expect(kotlin).toContain(text)
  })

  it('an operator gives an operand, or runs one', () => {
    const swift = emit(OPERATORS, 'swift')
    for (const text of ['Text(verbatim: "\\((on ? "open" : ""))")', 'Text(verbatim: "\\((count != 0 ? "some" : String(count)))")', 'if !(state.rawValue).isEmpty {', 'if let onDone {\n            onDone()', 'if !on {\n      say("b")']) expect(swift).toContain(text)
    const kotlin = emit(OPERATORS, 'kotlin')
    for (const text of ['Text(text = "${(if (on) "open" else "")}")', 'Text(text = "${(if (count != 0L) "some" else (count).toString())}")', 'if ((state.rawValue).isNotEmpty()) {', 'if (!on) {\n      say("b")']) expect(kotlin).toContain(text)
  })

  it('a handler of a primitive knows what it is given, and what it hands on is written for its place', () => {
    const swift = emit(HANDLERS, 'swift')
    for (const text of [
      'count = !(v).isEmpty ? 1 : 0', 'name = "is " + String(v)', 'selection: Binding(get: { mode.rawValue }', 'PyreonSelectOption(value: $0.value.rawValue, label: $0.label)',
      'onText(newValue.rawValue)', 'save(newValue.rawValue)', 'mine(newValue.rawValue)', 'mode = newValue', 'name = newValue.rawValue', 'on ? mode.rawValue : "none"',
    ]) expect(swift).toContain(text)
    const kotlin = emit(HANDLERS, 'kotlin')
    for (const text of [
      'count = if ((v).isNotEmpty()) 1L else 0L', 'PyreonSelect(value = mode.rawValue', 'PyreonSelectOption(value = it.value.rawValue, label = it.label)',
      'onText(newValue.rawValue)', 'save(newValue.rawValue)', 'mine(newValue.rawValue)', 'mode = newValue', 'name = newValue.rawValue', 'if (on) mode.rawValue else "none"',
      '        Mode.grid -> {\n          Text(text = "a")\n        }\n        else -> {}\n',
    ]) expect(kotlin).toContain(text)
  })

  it('a list that a call starts from keeps its own type; whole numbers in it are fractions where the place wants those', () => {
    const swift = emit(LISTS, 'swift')
    for (const text of ['modes = ["g", "x"].map(', 'modes = (modes + ["g"].map(', 'onModes((["grid", "list-view"]).filter(']) expect(swift).toContain(text)
    const kotlin = emit(LISTS, 'kotlin')
    for (const text of ['modes = listOf("g", "x").map(', 'modes = (modes + listOf("g").map(', 'onModes((listOf("grid", "list-view")).filter(', 'sizes = listOf(1.0, 2.0).filter(']) expect(kotlin).toContain(text)
  })

  it('the start of a signal can read a constant that is a list of words', () => {
    const swift = emit(STARTS, 'swift')
    for (const text of ['chosen: [Mode] = ([.listView, .grid] as [Mode])', 'first: Mode = ([.listView, .grid] as [Mode])[0]', 'texts: [String] = (["list-view", "grid"])', 'var all: [Mode]']) expect(swift).toContain(text)
    expect(emit(STARTS, 'kotlin')).toContain('data class __Obj0(var all: List<Mode>, var n: Long)')
  })

  for (const [name, source] of [['functions', FUNCTIONS], ['operators', OPERATORS], ['handlers', HANDLERS], ['lists', LISTS], ['starts', STARTS]] as const) {
    it.runIf(isSwiftcAvailable())(`${name} compile for iOS`, () => {
      expect(validateSwiftWithStubs(emit(source, 'swift'))).toMatchObject({ ok: true })
    }, 600_000)

    it.runIf(isKotlincAvailable())(`${name} compile for Android`, () => {
      expect(validateKotlin(emit(source, 'kotlin'))).toMatchObject({ ok: true })
    }, 600_000)
  }
})

describe('a place in another file', () => {
  const root = mkdtempSync(join(tmpdir(), 'pyreon-place-types-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  const FILES = {
    'Shared.tsx': `import { Button } from '@pyreon/primitives'
export type Mode = 'list-view' | 'grid'
export function textFor(f: (n: number, m: Mode) => string): string { return f(1, 'grid') }
export function Pick(props: { format: (n: number) => string; onPick: (m: Mode, at: number) => void }) {
  return <Button onPress={() => props.onPick('grid', 1)}>{props.format(1)}</Button>
}
`,
    'App.tsx': `import { signal } from '@pyreon/reactivity'
import { Stack, Text } from '@pyreon/primitives'
import { Pick, textFor } from './Shared'
import type { Mode } from './Shared'
export function App() {
  const mode = signal<Mode>('list-view')
  return <Stack><Pick format={(n) => 'nr ' + n} onPick={(m) => mode.set(m)} /><Text>{textFor((n, m) => m + n)}{textFor((n) => 'x' + n)}{mode()}</Text></Stack>
}
`,
  }

  const compile = (target: Target): string[] => {
    for (const [name, text] of Object.entries(FILES)) writeFileSync(join(root, name), text)
    const compiledModules = Object.keys(FILES).map((name) => join(root, name))

    return Object.entries(FILES).map(([name, source]) => {
      const { code, warnings } = transform(source, { target, filename: join(root, name), compiledModules })
      expect(warnings, `${name}, ${target}`).toEqual([])

      return code
    })
  }

  it('an imported function and an imported component give their types too', () => {
    const [, swift] = compile('swift')
    for (const text of ['format: { n in "nr " + String(n) }', 'onPick: { m, _ in mode = m }', 'textFor({ n, m in m.rawValue + String(n) })', 'textFor({ n, _ in "x" + String(n) })']) expect(swift).toContain(text)
    const [, kotlin] = compile('kotlin')
    for (const text of ['format = { n -> "nr " + (n).toString() }', 'onPick = { m, _ -> mode = m }', 'textFor({ n, m -> m.rawValue + (n).toString() })', 'textFor({ n, _ -> "x" + (n).toString() })']) expect(kotlin).toContain(text)
  })

  it.runIf(isSwiftcAvailable())('compiles for iOS', () => {
    expect(validateSwiftFilesWithStubs(compile('swift'))).toMatchObject({ ok: true })
  }, 600_000)

  it.runIf(isKotlincAvailable())('compiles for Android', async () => {
    expect(await validateKotlinFiles(compile('kotlin'))).toMatchObject({ ok: true })
  }, 600_000)
})

describe('a place without one type', () => {
  const warningsOf = (body: string, target: Target): string[] => transform(`${HEAD}${body}`, { target }).warnings

  it('a function for one of two function types is named, unless it says its own', () => {
    const VARIABLE = "type F = ((n: number) => string) | ((s: string) => string)\nconst f: F = (n) => 'a' + n\nexport function A() { return <Text>{f(1 as never)}</Text> }"
    const ARGUMENT = "function textFor(f: ((n: number) => string) | ((s: string) => string)): string { return typeof f }\nexport function A() { return <Text>{textFor((n) => 'a' + n)}</Text> }"
    for (const target of TARGETS) {
      expect(warningsOf(VARIABLE, target).join('\n'), target).toContain('the type of `f` is not one function type. Write the types on the function: `(n: …) =>`.')
      expect(warningsOf(ARGUMENT, target).join('\n'), target).toContain('takes functions of 2 types, so `n` has no type natively and the native build fails. Write it on the parameter: `(n: …) =>`.')
      for (const place of [VARIABLE, ARGUMENT]) {
        expect(warningsOf(place.replace('(n) =>', '(n: number) =>'), target).join('\n'), target).not.toMatch(/has no type natively|have no type natively/)
      }
    }
  })

  it('a call of a parameter that has no type stays, and is named', () => {
    const FOO = "function Foo(props: { wrap: any }) { return <Text>{String(props.wrap(() => 'x'))}</Text> }\n"
    const app = (wrap: string): string => `${HEAD}${FOO}export function A() { const make = signal(0); return <Stack><Foo wrap={${wrap}} /><Text>{make()}</Text></Stack> }`
    for (const [target, arrow, optional] of [['swift', ' in', '?'], ['kotlin', ' ->', '?.invoke']] as const) {
      for (const [wrap, call] of [['(make) => make()', 'make()'], ['(make: any) => make()', 'make()'], ['(make) => make?.()', `make${optional}()`]] as const) {
        const { code, warnings } = transform(app(wrap), { target })
        expect(code, target).toContain(`{ make${arrow} ${call} }`)
        expect(warnings.join('\n'), target).toContain('`make()`: `make` has no type, so the native build fails: it can be a function or a value. Give it a type where it is declared (`(make: () => string) => …`), or give one to the place that its function is written for.')
      }
      for (const typed of [app('(make: () => string) => make()'), app('(make) => make()').replace('wrap: any', 'wrap: (make: () => string) => string')]) {
        const { code, warnings } = transform(typed, { target })
        expect(code, target).toContain(`{ make${arrow} make() }`)
        expect(warnings, target).toEqual([])
      }
    }
  })

  it('an operator whose value no native type holds is named', () => {
    for (const target of TARGETS) {
      expect(warningsOf('export function A() { const on = signal(true); const row = signal({ n: 1 }); const x = on() && row(); return <Text>{String(x)}</Text> }', target).join('\n'), target).toMatch(/does NOT lower to iOS or Android/)
    }
  })
})
