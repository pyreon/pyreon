// Two bindings of one name, an outer one and a nearer one, in every combination of the tables below. Giving the OUTER one
// another name must change nothing in the output but that name: whatever else changes was looked up by its text.
//
// The words `OUTER`, `INNER` and `READ` stand for the two names and for the place where the outer one is read. `signal`
// has another name in the programs, so that it can be the name that is tested.
import { isRuntimeName } from '../own-names'
import { transform } from './first-party-plugins'

type Target = 'swift' | 'kotlin'

/** One combination: the program for a name of the outer binding, and how the two outputs are compared. */
export interface Pair {
  readonly id: string
  write(outer: string): string
  /** The first line that differs in more than the name: what it is, and what it should be. */
  compare(same: string, other: string): readonly [is: string, should: string] | undefined
}

/** The other name of the outer binding: one that nothing else in the programs has. */
const OTHER = 'outer9'

/** A message says `signal` as the file imports it, which is `cell`; a prop with that name gets it too. */
const inPackageNames = (message: string): string => message.replace(/\bcell\b/g, 'signal')

/**
 * The output, and its warnings in a line each, or why the compile stops. What a file's tag decides (the name of its
 * state, of an object's shape) is left out.
 */
function compile(source: string, target: Target): { code: string; warnings: string } {
  try {
    const { code, warnings } = transform(source, { target, filename: 'app.tsx' })

    return { code: code.replace(/PyreonModuleState_\w+/g, 'STATE').replace(/__Obj(\d+)_\w+/g, '__Obj$1'), warnings: warnings.map(inPackageNames).join('\n') }
  } catch (error) {
    return { code: '', warnings: (error as Error).message }
  }
}

const word = (text: string, from: string, to: string): string => text.replace(new RegExp(`\\b${from}\\b`, 'g'), () => to)

/** Every pair whose output, or a warning, differs in more than the name, on both targets. */
export function differencesOf(pairs: readonly Pair[], name: string): string[] {
  const differences: string[] = []
  for (const target of ['swift', 'kotlin'] as const) {
    for (const pair of pairs) {
      const other = compile(pair.write(OTHER), target)
      const same = compile(pair.write(name), target)
      const line = pair.compare(same.code, other.code) ?? firstOf(same.warnings.split('\n'), other.warnings.replaceAll(OTHER, name).split('\n'), () => false)
      if (line !== undefined) differences.push(`${target} ${pair.id}\n  is     ${line[0].trim()}\n  should ${line[1].trim()}`)
    }
  }

  return differences
}

const firstOf = (is: readonly string[], should: readonly string[], fits: (is: string, should: string, at: number) => boolean): readonly [string, string] | undefined => {
  const at = should.findIndex((line, i) => line !== is[i] && !fits(is[i] ?? '', line, i))
  if (at >= 0) return [is[at] ?? '', should[at]!]

  return is.length > should.length ? [is[should.length]!, ''] : undefined
}

// ---------------------------------------------------------------------------
// A component: a binding of the module or of the component beside one of a callback, a function, a handler or a loop.

const COMPONENT_IMPORTS = `import { computed, effect, signal as cell } from '@pyreon/reactivity'
import { For, onMount } from '@pyreon/core'
import { useStorage } from '@pyreon/storage'
import { useClipboard, useCounter, useOnline, useToggle } from '@pyreon/hooks'
import { createMachine } from '@pyreon/machine'
import { useForm } from '@pyreon/form'
import { useQuery } from '@pyreon/query'
import { useNavigate, useParams, useRouter } from '@pyreon/router'
import { defineStore } from '@pyreon/store'
import { model } from '@pyreon/state-tree'
import { Button, Image, Stack, Text } from '@pyreon/primitives'
interface Row { a: number; t: string }
type Mood = 'calm' | 'loud'
const out = cell(0)
const say = cell('')
const rows = cell<Row[]>([{ a: 1, t: 'x' }])
function three(): number { return 3 }
const useBag = defineStore('bag', () => { const n = cell(1); const add = (): void => { n.set(2) }; return { n, add } })
`

/** By kind: what the module declares, what the component declares, and how it is read. */
const OUTER: Record<string, readonly [module: string, component: string, read: string]> = {
  throwingFunction: [`function OUTER(x: number): number { if (x > 9) throw new Error('n'); return x + 100 }`, '', 'OUTER(1)'],
  functionOfARow: ['function OUTER(r: Row): number { return r.a }', '', `OUTER({ a: 1, t: 'x' })`],
  functionWithAFraction: ['function OUTER(x: number): number { return x / 2 }', '', 'OUTER(1)'],
  enumeration: [`enum OUTER { A = 'a', B = 'b' }`, '', 'OUTER.A'],
  storage: ['', `const OUTER = useStorage('k', 1)`, 'OUTER()'],
  online: ['', 'const OUTER = useOnline()', `OUTER() ? 'y' : 'n'`],
  toggle: ['', 'const OUTER = useToggle()', `OUTER.value() ? 'y' : 'n'`],
  machine: ['', `const OUTER = createMachine({ initial: 'a', states: { a: { on: { GO: 'b' } }, b: {} } })`, 'OUTER()'],
  form: ['', `const OUTER = useForm({ initialValues: { a: 'x' }, onSubmit: async () => {} })`, 'OUTER.values().a'],
  query: ['', `const OUTER = useQuery(() => ({ queryKey: ['a'], queryFn: async () => { const r = await fetch('https://e.x/a'); return (await r.json()) as Row } }))`, `OUTER.isPending() ? 'y' : 'n'`],
  propsParameter: ['', '', 'OUTER.n'],
  clipboard: ['', 'const OUTER = useClipboard()', `OUTER.copied() ? 'y' : 'n'`],
  counter: ['', 'const OUTER = useCounter(1)', 'OUTER.count()'],
  parameters: ['', 'const OUTER = useParams<{ id: string }>()', 'OUTER.id'],
  navigate: ['', 'const OUTER = useNavigate()', `<Button onPress={() => { OUTER('/a') }}>go</Button>`],
  storeOfTheApp: ['', 'const OUTER = useBag()', 'OUTER.store.n()'],
  storeItself: [`const OUTER = defineStore('box', () => { const n = cell(1); return { n } })`, '', 'OUTER().store.n()'],
  modelInstance: ['const OUTER = model({ state: { n: 1 } }).actions((self) => ({ add: (): void => { self.n.set(2) } })).create()', '', 'OUTER.n()'],
  router: ['', 'const OUTER = useRouter()', `String(OUTER.currentRoute().path)`],
  moduleNumber: ['const OUTER = 100', '', 'OUTER'],
  moduleString: [`const OUTER = 'm'`, '', 'OUTER'],
  moduleObject: ['const OUTER = { a: 100, z: 2 }', '', 'OUTER.a'],
  moduleList: ['const OUTER = [100, 200]', '', 'OUTER.length'],
  moduleLet: ['let OUTER = 100', '', 'OUTER'],
  moduleMap: ['const OUTER = new Map<string, number>()', '', 'OUTER.size'],
  moduleFn: ['function OUTER(): number { return 100 }', '', 'OUTER()'],
  moduleFn1: ['function OUTER(x: number): number { return x + 100 }', '', 'OUTER(1)'],
  moduleArrow: ['const OUTER = (): number => 100', '', 'OUTER()'],
  moduleArrow1: ['const OUTER = (x: number): number => x + 100', '', 'OUTER(1)'],
  moduleSignal: ['const OUTER = cell(100)', '', 'OUTER()'],
  moduleSignalText: [`const OUTER = cell('m')`, '', 'OUTER()'],
  moduleSignalList: ['const OUTER = cell<number[]>([100])', '', 'OUTER().length'],
  moduleComputed: ['const OUTER = computed(() => out() + 100)', '', 'OUTER()'],
  constNumber: ['', 'const OUTER = 100', 'OUTER'],
  constString: ['', `const OUTER = 'c'`, 'OUTER'],
  constFromProp: ['', 'const OUTER = props.n * 2', 'OUTER'],
  constObject: ['', 'const OUTER = { a: 100, z: 2 }', 'OUTER.a'],
  constList: ['', 'const OUTER = [100, 200]', 'OUTER.length'],
  constLet: ['', 'let OUTER = 100', 'OUTER'],
  signal: ['', 'const OUTER = cell(100)', 'OUTER()'],
  signalText: ['', `const OUTER = cell('c')`, 'OUTER()'],
  signalList: ['', 'const OUTER = cell<number[]>([100])', 'OUTER().length'],
  signalRow: ['', `const OUTER = cell<Row>({ a: 1, t: 'x' })`, 'OUTER().a'],
  computed: ['', 'const OUTER = computed(() => out() + 100)', 'OUTER()'],
  fn: ['', 'function OUTER(): number { return 100 }', 'OUTER()'],
  arrow: ['', 'const OUTER = (): number => 100', 'OUTER()'],
  arrow1: ['', 'const OUTER = (x: number): number => x + 100', 'OUTER(1)'],
  functionByName: ['', 'const OUTER = three', 'OUTER()'],
  signalOfWords: ['', `const OUTER = cell<Mood>('calm')`, `OUTER() === 'calm' ? 'y' : 'n'`],
  elementHelper: ['', 'const OUTER = (r: Row) => <Text>{r.t}</Text>', `<>{OUTER({ a: 1, t: 'x' })}</>`],
  moduleElementHelper: ['const OUTER = (r: Row) => <Text>{r.t}</Text>', '', `<>{OUTER({ a: 1, t: 'x' })}</>`],
}

const TEXT = (element: string): string => `return <Stack><Text>{READ}</Text>${element}</Stack>`
/** An element does not stand in a text. */
const placed = (body: string, read: string): string => (read.startsWith('<') ? body.replaceAll('<Text>{READ}</Text>', 'READ') : body)
const PRESS = (body: string): string => TEXT(`<Button onPress={() => { ${body} }}>x</Button>`)

/** By kind: the rest of the component, with the nearer binding. */
const INNER: Record<string, string> = {
  map: PRESS(`const INNER = new Map<string, number>(); INNER.set('a', 1); out.set(INNER.size)`),
  set: PRESS(`const INNER = new Set<number>(); INNER.add(1); out.set(INNER.size)`),
  push: PRESS('const INNER: number[] = []; INNER.push(1); out.set(INNER.length)'),
  fnParamCalled: `const f = (INNER: (x: number) => number): number => INNER(2) + 1\n  ${TEXT('<Text>{f((x) => x)}</Text>')}`,
  fnOfARow: PRESS(`const INNER = (r: Row): number => r.a; out.set(INNER({ a: 1, t: 'q' }))`),
  fnFraction: PRESS(`const INNER = (x: number): number => x / 4; out.set(INNER(2))`),
  updater: PRESS('out.update((INNER) => INNER + 1)'),
  fieldNamedValue: `const f = (INNER: { value: number }): number => INNER.value\n  ${TEXT('<Text>{f({ value: 2 })}</Text>')}`,
  optional: `const f = (INNER?: string): string => (INNER !== undefined ? INNER.toUpperCase() : 'none')\n  ${TEXT(`<Text>{f('q')}</Text>`)}`,
  optionalFunction: `const f = (INNER?: () => void): void => { INNER?.() }\n  ${PRESS('f(() => { out.set(1) })')}`,
  optionalGuard: `const f = (INNER: string | undefined): string => { if (INNER === undefined) return 'none'; return INNER.trim() }\n  ${TEXT(`<Text>{f('q')}</Text>`)}`,
  object: PRESS(`const INNER = { a: 'q', b: 2 }; say.set(INNER.a + String(INNER.b))`),
  asyncParam: PRESS(`const go = async (INNER: number): Promise<void> => { out.set(INNER) }; go(2)`),
  timer: PRESS('const INNER = setTimeout(() => { out.set(1) }, 5); clearTimeout(INNER)'),
  forTernary: TEXT(`<For each={rows()} by={(INNER) => INNER.t}>{(INNER) => (INNER.a > 0 ? <Text>{INNER.t}</Text> : <Text>none</Text>)}</For>`),
  sort: TEXT(`<Text>{[2, 1].sort((INNER, k) => INNER - k).join(',')}</Text>`),
  find: TEXT(`<Text>{rows().find((INNER) => INNER.a === 1)?.t ?? 'none'}</Text>`),
  signalRead: PRESS('const INNER = say(); say.set(INNER + INNER.length)'),
  callback: TEXT(`<Text>{[1, 2].map((INNER) => INNER + 1).join(',')}</Text>`),
  callbackBlock: TEXT(`<Text>{[1, 2].map((INNER) => { const k = INNER + 1; return k * INNER }).join(',')}</Text>`),
  callbackRow: TEXT(`<Text>{rows().map((INNER) => INNER.a + 1).join(',')}</Text>`),
  callbackText: TEXT(`<Text>{['q'].map((INNER) => INNER + '!').join(',')}</Text>`),
  callbackTmpl: TEXT("<Text>{['q'].map((INNER) => `n${INNER}`).join(',')}</Text>"),
  callbackLen: TEXT(`<Text>{['q'].map((INNER) => INNER.length).join(',')}</Text>`),
  callbackCond: TEXT(`<Text>{[1, 2].map((INNER) => (INNER > 1 ? 'big' : 'small')).join(',')}</Text>`),
  callbackBool: TEXT(`<Text>{[true].filter((INNER) => INNER).length}</Text>`),
  callbackIndex: TEXT(`<Text>{[1, 2].map((k, INNER) => k + INNER).join(',')}</Text>`),
  callbackDestruct: TEXT(`<Text>{rows().map(({ a: INNER }) => INNER + 1).join(',')}</Text>`),
  nested: TEXT(`<Text>{[1, 2].map((INNER) => [3].map((k) => k + INNER).join('')).join(',')}</Text>`),
  forChild: TEXT(`<For each={[1, 2]} by={(x) => x}>{(INNER) => <Text>{INNER + 1}</Text>}</For>`),
  forRow: TEXT(`<For each={rows()} by={(INNER) => INNER.a}>{(INNER) => <Text>{INNER.t}</Text>}</For>`),
  forGap: TEXT(`<For each={[1, 2]} by={(x) => x}>{(INNER) => <Stack gap={INNER}><Text>q</Text></Stack>}</For>`),
  forLabel: TEXT(`<For each={['q']} by={(x) => x}>{(INNER) => <Button aria-label={INNER} onPress={() => { say.set(INNER) }}>{INNER}</Button>}</For>`),
  handlerConst: PRESS('const INNER = 5; out.set(INNER + 1)'),
  handlerLet: PRESS('let INNER = 5; INNER = INNER + 1; INNER += 2; out.set(INNER)'),
  handlerNested: PRESS('const INNER = 5; [1].forEach((k) => { out.set(INNER + k) })'),
  handlerParam: PRESS('[1].forEach((INNER) => { out.set(INNER) })'),
  handlerText: PRESS(`const INNER = 'q'; say.set(INNER)`),
  handlerRow: PRESS(`const INNER = { a: 5, t: 'q' }; rows.set([INNER]); out.set(INNER.a)`),
  handlerShort: PRESS(`const a = 5; const INNER = 'q'; rows.set([{ a, t: INNER }])`),
  handlerFn: PRESS(`const INNER = (x: number): number => x + 5; out.set(INNER(2))`),
  handlerFnByName: PRESS('const INNER = three; out.set(INNER())'),
  handlerFnOfTwo: PRESS('const INNER = out() > 1 ? three : () => 4; out.set(INNER())'),
  handlerFnOfWord: PRESS(`const INNER = (): string => 'calm'; out.set(INNER() === 'calm' ? 1 : 2)`),
  handlerFn0: PRESS(`const INNER = (): number => 5; out.set(INNER())`),
  handlerIf: PRESS('const INNER = out(); if (INNER > 1) { out.set(INNER) } else { out.set(0) }'),
  handlerList: PRESS('const INNER = [1, 2]; out.set(INNER.length)'),
  loop: PRESS('for (const INNER of [1, 2]) { out.set(INNER + 1) }'),
  loopRow: PRESS('for (const INNER of rows()) { out.set(INNER.a) }'),
  loopRange: PRESS('for (let INNER = 0; INNER < 3; INNER++) { out.set(INNER) }'),
  whileLoop: PRESS('let INNER = 0; while (INNER < 3) { INNER++; out.set(INNER) }'),
  switchOn: PRESS(`const INNER = say(); switch (INNER) { case 'a': out.set(1); break; default: out.set(2) }`),
  caught: PRESS(`try { if (out() > 3) throw new Error('n'); out.set(1) } catch (INNER) { say.set((INNER as Error).message) }`),
  takenApart: PRESS('const { a: INNER, t } = rows()[0]!; out.set(INNER); say.set(t)'),
  takenApartList: PRESS('const [INNER, k] = [1, 2]; out.set(INNER! + k!)'),
  functionInside: PRESS('const f = (k: number): number => { const INNER = k * 2; return INNER + 1 }; out.set(f(2))'),
  blockInside: PRESS('out.set(1); if (out() > 0) { const INNER = 5; out.set(INNER) } out.set(2)'),
  optionalAnd: `const f = (INNER: string | undefined, k: number): number => { if (INNER !== undefined && k > 1) return INNER.length; return 0 }\n  ${TEXT(`<Text>{f('q', 2)}</Text>`)}`,
  imageOfARow: TEXT(`<For each={['a.png']} by={(x) => x}>{(INNER) => <Image src={INNER} alt="a" />}</For>`),
  fnParam: `const f = (INNER: number): number => INNER + 1\n  ${TEXT('<Text>{f(2)}</Text>')}`,
  fnParamText: `const f = (INNER: string): string => INNER + '!'\n  ${TEXT(`<Text>{f('q')}</Text>`)}`,
  fnLocal: `function f(x: number): number { const INNER = x * 3; return INNER + 1 }\n  ${TEXT('<Text>{f(2)}</Text>')}`,
  fnCallback: `const f = (INNER: () => number): number => INNER() + 1\n  ${TEXT('<Text>{f(() => 3)}</Text>')}`,
  computedLocal: `const f = computed(() => { const INNER = out() * 2; return INNER + 1 })\n  ${TEXT('<Text>{f()}</Text>')}`,
  computedCallback: `const f = computed(() => rows().map((INNER) => INNER.a).length)\n  ${TEXT('<Text>{f()}</Text>')}`,
  computedReduce: `const f = computed(() => rows().reduce((INNER, r) => INNER + r.a, 0))\n  ${TEXT('<Text>{f()}</Text>')}`,
  effectLocal: `effect(() => { const INNER = out() * 2; if (INNER > 3) say.set(String(INNER)) })\n  ${TEXT('')}`,
  mountLocal: `onMount(() => { const INNER = 5; out.set(INNER) })\n  ${TEXT('')}`,
  rowHelper: `const row = (INNER: Row) => <Text>{INNER.t}</Text>\n  ${TEXT('<For each={rows()} by={(x) => x.a}>{(r) => row(r)}</For>')}`,
  helperParam: `${TEXT('<Text>{helper(2)}</Text>')}`,
}

const HELPER = 'function helper(INNER: number): number { return INNER + 1 }'

/** The name of a binding in native code: a runtime's name is another one there (`compact_`). A key keeps it. */
const bindingName = (name: string): string => (isRuntimeName(name) ? `${name}_` : name)

const isDeclaration = (line: string): boolean => /^(@ViewBuilder )?(private|fun|func|let|var|val|\s*(private )?(let|var|val|func|fun|@State private var|override)) /.test(line)

/** An accessor of a property that is read through a second name stands on lines of its own. */
const withoutAccessors = (text: string): string[] => text.split('\n').filter((line) => line.trim() !== '' && !/^\s+(get\(\)|set\()/.test(line))

/** What the module declares is reached through a second name (`__pyreonFn_size`) where the native scope hides it. */
function compareWithSecondName(written: string, same: string, other: string): readonly [string, string] | undefined {
  const name = bindingName(written)
  const second = `__pyreonFn_${name}`
  if (!same.includes(second)) return firstOf(withoutAccessors(same), withoutAccessors(other.replaceAll(OTHER, name)), () => false)
  const declared = new RegExp(`\\n[^\\n]*(?:private (?:let|var|val|func|fun) )${second}[\\s\\S]*?(?=\\n\\S|$)`, 'g')

  return firstOf(
    withoutAccessors(same.replace(declared, '').replaceAll(second, OTHER)),
    withoutAccessors(other),
    (is, should) => isDeclaration(is) && isDeclaration(should) && should.replaceAll(OTHER, name) === is,
  )
}

export function componentPairs(name: string): Pair[] {
  return Object.entries(OUTER).flatMap(([outerKind, [module, component, read]]) =>
    Object.entries(INNER).map(([innerKind, rest]) => ({
      id: `${outerKind} × ${innerKind}`,
      write: (outer) =>
        [
          COMPONENT_IMPORTS,
          rest.includes('helper(') ? word(HELPER, 'INNER', name) : '',
          word(module, 'OUTER', outer),
          `export function App(${outerKind === 'propsParameter' ? outer : 'props'}: { n: number }) {`,
          word(component, 'OUTER', outer),
          word(word(placed(rest, read), 'READ', word(read, 'OUTER', outer)), 'INNER', name),
          '}',
        ].join('\n'),
      // A type has its own name in native code, as a key has.
      compare: (same, other) => (outerKind === 'enumeration' && bindingName(name) !== name ? compareKey(name, same, other) : compareWithSecondName(name, same, other)),
    })),
  )
}

const HANDLER = /onPress=\{\(\) => \{ (.*?) \}\}/

/**
 * The same with the handler's body in a guard that asks two questions. Natively that is an `if` for each question, so
 * the second one has a copy of the body.
 */
export function copiedPairs(name: string): Pair[] {
  const guarded = (source: string): string =>
    source
      .replace('{ n: number }', '{ n: number; tag?: string }')
      .replace(HANDLER, (_, body: string) => `onPress={() => { if (props.tag === undefined) return; if (out() > 1 || props.tag === undefined) { ${body}; return } say.set(props.tag) }}`)

  return componentPairs(name)
    .filter((pair) => !pair.id.startsWith('propsParameter') && HANDLER.test(pair.write(OTHER)))
    .map((pair) => ({ ...pair, id: `copied: ${pair.id}`, write: (outer) => guarded(pair.write(outer)) }))
}

// ---------------------------------------------------------------------------
// The body of a store's action, of a model's action and of a function of the file.

const BODY_IMPORTS = `import { computed, signal as cell } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { model } from '@pyreon/state-tree'
import { Text } from '@pyreon/primitives'
interface Row { a: number; t: string }
const rows = cell<Row[]>([{ a: 1, t: 'x' }])
`

type Outer = Readonly<Record<string, readonly [declaration: string, read: string]>>

const OF_THE_MODULE: Outer = {
  moduleNumber: ['const OUTER = 100', 'OUTER'],
  moduleString: [`const OUTER = 'm'`, 'OUTER.length'],
  moduleList: ['const OUTER = [100, 200]', 'OUTER.length'],
  moduleObject: ['const OUTER = { a: 100, z: 2 }', 'OUTER.a'],
  moduleLet: ['let OUTER = 100', 'OUTER'],
  moduleMap: ['const OUTER = new Map<string, number>()', 'OUTER.size'],
  moduleFn: ['function OUTER(): number { return 100 }', 'OUTER()'],
  moduleArrow1: ['const OUTER = (x: number): number => x + 100', 'OUTER(1)'],
  moduleSignal: ['const OUTER = cell(100)', 'OUTER()'],
  moduleSignalText: [`const OUTER = cell('m')`, 'OUTER().length'],
  moduleComputed: ['const OUTER = computed(() => rows().length + 100)', 'OUTER()'],
}

const OF_THE_STORE: Outer = {
  signal: ['const OUTER = cell(100)', 'OUTER()'],
  signalText: [`const OUTER = cell('m')`, 'OUTER().length'],
  signalList: ['const OUTER = cell<number[]>([100])', 'OUTER().length'],
  signalRow: [`const OUTER = cell<Row>({ a: 1, t: 'x' })`, 'OUTER().a'],
  computed: ['const OUTER = computed(() => out() + 100)', 'OUTER()'],
  fn: ['const OUTER = (): number => 100', 'OUTER()'],
  fn1: ['const OUTER = (x: number): number => x + 100', 'OUTER(1)'],
}

const OF_THE_MODEL: Outer = {
  field: ['OUTER: 100', 'self.OUTER()'],
  fieldText: [`OUTER: 'm'`, 'self.OUTER().length'],
  fieldSet: ['OUTER: 100', 'self.OUTER()'],
  fieldUpdate: ['OUTER: 100', 'self.OUTER()'],
  fieldPlus: ['OUTER: 100', 'self.OUTER()'],
  fieldRow: [`OUTER: { a: 1, t: 'x' } as Row`, 'self.OUTER().a'],
}

/** What the action does with a field of the model before it reads it. */
const FIRST: Readonly<Record<string, string>> = {
  fieldSet: 'self.OUTER.set(3); ',
  fieldUpdate: 'self.OUTER.update((v) => v + 1); ',
  fieldPlus: 'self.OUTER.set(self.OUTER() + 2); ',
}

/** By kind: the parameter of the action, and its body. `SET(x)` writes the result; `within…` reads the field inside the nearer binding. */
const BODY: Readonly<Record<string, readonly [parameter: string, body: string]>> = {
  param: ['INNER: number', 'SET(INNER + 1); SET(READ)'],
  paramText: ['INNER: string', 'SET(INNER.length); SET(READ)'],
  paramRow: ['INNER: Row', 'SET(INNER.a); SET(READ)'],
  paramList: ['INNER: number[]', 'SET(INNER.length); SET(READ)'],
  paramFn: ['INNER: () => number', 'SET(INNER()); SET(READ)'],
  const: ['', 'const INNER = 5; SET(INNER + 1)'],
  constNested: ['', '{ const INNER = 5; SET(INNER + 1) } SET(READ)'],
  let: ['', 'let INNER = 5; INNER = INNER + 1; INNER += 2; SET(INNER)'],
  text: ['', `const INNER = 'q'; SET(INNER.length)`],
  row: ['', `const INNER = { a: 5, t: 'q' }; rows.set([INNER]); SET(INNER.a)`],
  short: ['', `const a = 5; const INNER = 'q'; rows.set([{ a, t: INNER }]); SET(1)`],
  callback: ['', 'SET([1, 2].map((INNER) => INNER + 1).length); SET(READ)'],
  callbackRow: ['', 'SET(rows().map((INNER) => INNER.a).length); SET(READ)'],
  reduce: ['', 'SET(rows().reduce((INNER, r) => INNER + r.a, 0)); SET(READ)'],
  each: ['', '[1, 2].forEach((INNER) => { SET(INNER) }); SET(READ)'],
  index: ['', 'SET([1, 2].map((k, INNER) => k + INNER).length); SET(READ)'],
  loop: ['', 'for (const INNER of [1, 2]) { SET(INNER + 1) } SET(READ)'],
  loopRow: ['', 'for (const INNER of rows()) { SET(INNER.a) } SET(READ)'],
  range: ['', 'for (let INNER = 0; INNER < 3; INNER++) { SET(INNER) } SET(READ)'],
  fn: ['', 'const INNER = (x: number): number => x + 5; SET(INNER(2))'],
  fn0: ['', 'const INNER = (): number => 5; SET(INNER())'],
  within: ['', 'SET([1, 2].map((INNER) => INNER + READ).length)'],
  withinRow: ['', 'SET(rows().map((INNER) => INNER.a + READ).length)'],
  withinEach: ['', '[1, 2].forEach((INNER) => { SET(INNER + READ) })'],
  withinLoop: ['', 'for (const INNER of [1, 2]) { SET(INNER + READ) }'],
  withinConst: ['', 'const INNER = 5; SET(INNER + READ)'],
  iff: ['', 'const INNER = rows().length; if (INNER > 1) { SET(INNER) } else { SET(0) }'],
}

/** `SET(x)` as the write of the place: `out.set(x)`, or `self.out.set(x)` in a model. */
function withWrites(body: string, write: string): string {
  let text = ''
  for (let at = 0; at < body.length; ) {
    if (!body.startsWith('SET(', at)) {
      text += body[at++]
      continue
    }
    let depth = 0
    let end = at + 'SET'.length
    do {
      if (body[end] === '(') depth++
      if (body[end] === ')') depth--
      end++
    } while (depth > 0)
    text += `${write}${body.slice(at + 'SET'.length, end)}`
    at = end
  }

  return text
}

interface Place {
  readonly name: 'store' | 'model' | 'function'
  /** Whether the outer binding is a member of the store or the model, not one of the module. */
  readonly isMember: boolean
  readonly outer: Outer
}

const PLACES: readonly Place[] = [
  { name: 'store', isMember: false, outer: OF_THE_MODULE },
  { name: 'store', isMember: true, outer: OF_THE_STORE },
  { name: 'model', isMember: false, outer: OF_THE_MODULE },
  { name: 'model', isMember: true, outer: OF_THE_MODEL },
  { name: 'function', isMember: false, outer: OF_THE_MODULE },
]

/** The file with two actions: one with the nearer binding, and a second one that only reads the outer binding. */
function fileWithActions({ name, isMember }: Place, { module, member, parameter, first, second, exported }: Record<'module' | 'member' | 'parameter' | 'first' | 'second' | 'exported', string>): string {
  if (name === 'store') {
    return `${BODY_IMPORTS}${module}
const useBag = defineStore('bag', () => {
  const out = cell(0)
  ${member}
  const act = (${parameter}): void => { ${first} }
  const act2 = (): void => { ${second} }
  return { out, act, act2${isMember ? `, ${exported}` : ''} }
})
export function App() { const b = useBag(); return <Text>{b.store.out()}</Text> }`
  }
  if (name === 'model') {
    return `${BODY_IMPORTS}${module}
const bag = model({ state: { out: 0${isMember ? `, ${member}` : ''} } })
  .actions((self) => ({ act: (${parameter}): void => { ${first} }, act2: (): void => { ${second} } }))
  .create()
export function App() { return <Text>{bag.out()}</Text> }`
  }

  return `${BODY_IMPORTS}const out = cell(0)
${module}
function act(${parameter}): void { ${first} }
function act2(): void { ${second} }
export function App() { return <Text>{out()}</Text> }`
}

/** A key that no binding can hide: only a key has this name in native code. */
const compareKey = (name: string, same: string, other: string): readonly [string, string] | undefined => firstOf(word(same, name, OTHER).split('\n'), other.split('\n'), () => false)

/**
 * A field of a model is read as `self.size` on iOS and as `this@Bag.size` on Android where a nearer binding has its
 * name, and by its bare name elsewhere.
 */
function compareField(name: string, isHidden: boolean, same: string, other: string): readonly [string, string] | undefined {
  if (bindingName(name) !== name) return compareKey(name, same, other)
  const should = other.split('\n')
  const second = should.findIndex((line) => line.includes('act2('))

  return firstOf(
    same.replaceAll(`self.${name}`, OTHER).replace(new RegExp(`this@\\w+\\.${name}\\b`, 'g'), OTHER).split('\n'),
    should,
    (is, line, at) => (!isHidden || at >= second || /^\s*var /.test(line)) && line.replaceAll(OTHER, name) === is,
  )
}

export function bodyPairs(name: string): Pair[] {
  return PLACES.flatMap((place) =>
    Object.entries(place.outer).flatMap(([outerKind, [declaration, read]]) =>
      Object.entries(BODY).flatMap(([bodyKind, [parameter, body]]): Pair[] => {
        const isField = place.name === 'model' && place.isMember
        if (bodyKind.startsWith('within') && !isField) return []
        // Beside a parameter of its name the outer binding can only be read as a field: `self.size()`.
        const readable = parameter === '' || isField ? body : body.replaceAll('; SET(READ)', '')
        const write = place.name === 'model' ? 'self.out.set' : 'out.set'
        const fill = (text: string, outer: string): string =>
          word(word(word(withWrites(text.replaceAll('SET(READ)', `${FIRST[outerKind] ?? ''}SET(READ)`), write), 'INNER', name), 'READ', read), 'OUTER', outer)

        return [
          {
            id: `${place.name}: ${outerKind} × ${bodyKind}`,
            write: (outer) => {
              const declared = word(declaration, 'OUTER', outer)

              return fileWithActions(place, {
                module: place.isMember ? '' : declared,
                member: place.isMember ? declared : '',
                parameter: word(parameter, 'INNER', name),
                first: fill(readable, outer),
                second: fill('SET(READ)', outer),
                exported: outer,
              })
            },
            compare: (same, other) =>
              place.isMember && bindingName(name) !== name ? compareKey(name, same, other) : isField ? compareField(name, parameter !== '' || bodyKind.startsWith('within'), same, other) : firstOf(same.split('\n'), other.replaceAll(OTHER, bindingName(name)).split('\n'), () => false),
          },
        ]
      }),
    ),
  )
}

// ---------------------------------------------------------------------------
// A prop read as `props.size`, which binds nothing in the source, beside a binding of its name.

const PROP_IMPORTS = `import { computed, effect, signal as cell } from '@pyreon/reactivity'
import { For, onMount } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'
interface Row { a: number; t: string }
const out = cell(0)
const rows = cell<Row[]>([{ a: 1, t: 'x' }])
`

const PROP: Readonly<Record<string, readonly [type: string, read: string]>> = {
  number: ['number', 'props.OUTER'],
  text: ['string', 'props.OUTER.length'],
  list: ['number[]', 'props.OUTER.length'],
  row: ['Row', 'props.OUTER.a'],
  fn: ['(x: number) => number', 'props.OUTER(1)'],
  fn0: ['() => number', 'props.OUTER()'],
  element: ['VNodeChild', 'props.OUTER'],
  render: ['(x: number) => VNodeChild', 'props.OUTER(1)'],
}

/** By kind: the body of the component. */
const BESIDE_A_PROP: Readonly<Record<string, string>> = {
  plain: 'return <Text>{READ}</Text>',
  callback: `return <Text>{[1, 2].map((INNER) => INNER + READ).join(',')}</Text>`,
  callbackBlock: `return <Text>{[1, 2].map((INNER) => { const k = INNER + READ; return k }).join(',')}</Text>`,
  nested: `return <Text>{[1, 2].map((INNER) => [3].map((k) => k + INNER + READ).join('')).join(',')}</Text>`,
  forChild: 'return <For each={[1, 2]} by={(x) => x}>{(INNER) => <Text>{INNER + READ}</Text>}</For>',
  forStack: 'return <For each={[1, 2]} by={(x) => x}>{(INNER) => <Stack><Text>{INNER}</Text>{READ}</Stack>}</For>',
  forPress: 'return <For each={[1, 2]} by={(x) => x}>{(INNER) => <Button onPress={() => { out.set(INNER + READ) }}>x</Button>}</For>',
  handler: 'return <Button onPress={() => { const INNER = 5; out.set(INNER + READ) }}>x</Button>',
  handlerEach: 'return <Button onPress={() => { [1].forEach((INNER) => { out.set(INNER + READ) }) }}>x</Button>',
  handlerBefore: 'return <Button onPress={() => { const k = READ; const INNER = 5; out.set(INNER + k) }}>x</Button>',
  handlerBlock: 'return <Button onPress={() => { out.set(OUTSIDE + READ); if (out() > 0) { const INNER = 5; out.set(INNER + READ) } out.set(OUTSIDE - READ) }}>x</Button>',
  caught: `return <Button onPress={() => { try { throw new Error('n') } catch (INNER) { out.set((INNER as Error).message.length + READ) } }}>x</Button>`,
  takenApart: 'return <Button onPress={() => { const { a: INNER } = rows()[0]!; out.set(INNER + READ) }}>x</Button>',
  loop: 'return <Button onPress={() => { for (const INNER of [1, 2]) { out.set(INNER + READ) } }}>x</Button>',
  optionalAnd: 'const f = (INNER: number | undefined): number => { if (INNER !== undefined && out() > 1) return INNER + READ; return 0 }\n  return <Text>{f(2)}</Text>',
  fnParam: 'const f = (INNER: number): number => INNER + READ\n  return <Text>{f(2)}</Text>',
  fnLocal: 'function f(x: number): number { const INNER = x * 3; return INNER + READ }\n  return <Text>{f(2)}</Text>',
  computedLocal: 'const f = computed(() => { const INNER = out() * 2; return INNER + READ })\n  return <Text>{f()}</Text>',
  effectLocal: 'effect(() => { const INNER = out() * 2; if (INNER > 3) out.set(READ) })\n  return <Text>x</Text>',
  mountLocal: 'onMount(() => { const INNER = 5; out.set(INNER + READ) })\n  return <Text>x</Text>',
  ownConst: 'const INNER = READ * 2\n  return <Text>{INNER + READ}</Text>',
  ownConstIn: 'const INNER = READ * 2\n  return <Text>{[1].map((k) => k + INNER + READ).join(",")}</Text>',
}

/** Lines that stand outside the nearer binding: declarations, what an effect reads, which is listed beside it, and those with the number that `OUTSIDE` stands for. */
const OUTSIDE = /^\s*((@ViewBuilder )?let|fun App|\.onChange\(of: |DisposableEffect\()|__pyEffect\d+Read\b.* = |\b7000L?\b/

/** The prop is `self.size` on iOS and has a second name on Android where a nearer binding has its name. */
function compareProp(name: string, useKind: string, same: string, other: string): readonly [string, string] | undefined {
  const second = `__pyreonProp_${name}`
  // The type of an element is a parameter of the view: `IdContent`.
  const elementOf = (prop: string): string => `${prop.charAt(0).toUpperCase()}${prop.slice(1)}Content`
  if (bindingName(name) !== name) return compareKey(name, same.replaceAll(elementOf(name), elementOf(OTHER)), other)

  return firstOf(
    same
      .replaceAll(elementOf(name), elementOf(OTHER))
      .replace(/\n {2}val __pyreonProp_\w+ = \w+/g, '')
      .replaceAll(`self.${name}`, OTHER)
      .replaceAll(second, OTHER)
      .replaceAll(`remember(${name})`, `remember(${OTHER})`)
      .split('\n'),
    other.split('\n'),
    (is, should) => (useKind === 'plain' || OUTSIDE.test(should)) && should.replaceAll(OTHER, name) === is,
  )
}

export function propPairs(name: string): Pair[] {
  return Object.entries(PROP).flatMap(([propKind, [type, read]]) =>
    Object.entries(BESIDE_A_PROP).map(([useKind, body]) => ({
      id: `props.${propKind} × ${useKind}`,
      write: (outer) => `${PROP_IMPORTS}export function App(props: { ${outer}: ${type} }) {\n  ${word(word(word(body.replaceAll('OUTSIDE', '7000'), 'INNER', name), 'READ', read), 'OUTER', outer)}\n}`,
      compare: (same, other) => compareProp(name, useKind, same, other),
    })),
  )
}
