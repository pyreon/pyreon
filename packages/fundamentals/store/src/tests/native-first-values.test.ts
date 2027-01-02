// @vitest-environment node
// What a signal of a store can start with on iOS and Android, and what an action or a component can set it to: each declared
// type with each way to write a value down, all of them built by `swiftc` and `kotlinc`. A whole number where the type has a
// `Double` is converted, however it is written.
import { join } from 'node:path'
import { createCompiler } from '@pyreon/native-compiler'
import { reactivityPlugin } from '@pyreon/reactivity/native-plugin'
import storePlugin from '../native-plugin'

type Validate = (code: string, options: { augment: unknown[] }) => { ok: boolean; error?: string }
interface Validators { isSwiftcAvailable(): boolean; isKotlincAvailable(): boolean; validateSwiftWithStubs: Validate; validateKotlin: Validate }
const validators = join(import.meta.dirname, '../../../../native/compiler/src/validate.ts')
const { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } = (await import(validators)) as Validators

const HEAD = `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'

type Double = number
type Float = number
type Mode = 'light' | 'dark'
interface Level { at: Double }
const MODE: Mode = 'dark'
const FIRST = 3
const HALF = 0.5
const NAMES = ['a', 'b']
const STEPS = [1, 2]
const HALVES = [0.5, 1.5]
const ROWS = [[1, 2], [3]]
const BOX = { at: 1, half: 0.5, list: [1, 2], in: { at: 2 } }
function three(): number { return 3 }
function maybe(): number | undefined { return FIRST > 1 ? 3 : undefined }
`

const NUMBERS = [
  '3', '-3', '0.5', '(3)', '60 * 5', 'FIRST / 2', 'FIRST', '-FIRST', 'HALF', 'FIRST as Double', 'BOX.at', 'BOX.half', 'BOX.in.at', 'STEPS[0]!', 'NAMES.length',
  'three()', 'maybe() ?? 2', 'Math.max(FIRST, 2)', 'FIRST > 1 ? 1 : 0', 'FIRST > 1 ? FIRST : 0.5',
]

const MISSING = ['null', 'FIRST > 1 ? FIRST : null', 'FIRST > 1 ? 0.5 : null', 'maybe() ?? null']

const LISTS = [
  '[]', ...NUMBERS.map((value) => `[${value}]`), '[1, 0.5, FIRST]', 'STEPS', 'HALVES', 'BOX.list', 'ROWS[0]!', 'STEPS.map((x) => x * 2)', 'FIRST > 1 ? STEPS : [1]',
  '[...STEPS]', '[...STEPS, 3]', '[...STEPS, 0.5]', '[1, ...HALVES]', '[...FIRST > 1 ? HALVES : [0.5], 3]', '[...(FIRST > 1 ? STEPS : []), 0.5]', '([1, 2])',
]

const ROWS = ['[]', '[[]]', '[[1, FIRST], [60 * 5]]', '[[1, 0.5], [2]]', '[STEPS]', '[HALVES, STEPS]', '[BOX.list]', 'ROWS']

/** The declared type, and what a signal of it starts with. */
const TABLE: readonly (readonly [type: string, values: readonly string[]])[] = [
  ['Double', NUMBERS],
  ['Double | null', [...NUMBERS, ...MISSING]],
  ['Double | undefined', [...NUMBERS, 'undefined', 'maybe()']],
  ['Float', NUMBERS],
  ['number', NUMBERS],
  ['number | null', [...NUMBERS, ...MISSING]],
  ...['Double[]', 'Array<Double>', 'readonly Double[]', 'number[]', 'Array<number>'].map((type) => [type, LISTS] as const),
  ...['Double[] | null', 'Array<Double> | null', 'number[] | null'].map((type) => [type, [...LISTS, 'null']] as const),
  ['(Double | null)[]', ['[]', '[1, null]', '[FIRST, null, BOX.at, 0.5]', 'STEPS']],
  ...['Double[][]', 'Array<Array<Double>>', 'number[][]'].map((type) => [type, ROWS] as const),
  ['Level', ['{ at: 1 }', '{ at: 0.5 }', '{ at: 60 * 5 }', '{ at: FIRST }', '{ at: -FIRST }']],
  ['Level | null', ['null', '{ at: 60 * 5 }']],
  ['Level[]', ['[]', '[{ at: 1 }, { at: FIRST }]']],
  ['Record<string, Double>', ['{}', '{ a: 1, b: 0.5 }', '{ a: FIRST, b: 60 * 5 }']],
  ['Record<string, number>', ['{}', '{ a: 1 }', '{ a: 1, b: 0.5 }']],
  ['Map<string, Double>', ["new Map([['a', 1]])"]],
  ['Map<string, number>', ["new Map([['a', 1]])", "new Map([['a', 0.5]])"]],
  ['Set<Double>', ['new Set([1, 0.5])', 'new Set([FIRST])', 'new Set(STEPS)']],
  ['Set<number>', ['new Set([1, 2])', 'new Set([0.5])']],
  ['Mode', ["'light'", 'MODE', "FIRST > 1 ? 'light' : 'dark'"]],
  ['Mode | null', ["'light'", 'MODE', "FIRST > 1 ? 'light' : 'dark'", 'null', "FIRST > 1 ? 'light' : null"]],
  ['Mode[]', ["['light']", '[]', '[MODE]']],
  ['string | null', ["'a'", 'null', "FIRST > 1 ? 'a' : null"]],
  ['string | undefined', ["'a'", 'undefined', "NAMES.find((name) => name === 'a')"]],
  ['string[] | null', ["['a']", 'NAMES', '[]', 'null']],
  ['boolean | null', ['true', 'FIRST > 1', 'null']],
]

const signals = TABLE.flatMap(([type, values]) => values.map((value) => `signal<${type}>(${value})`))

/** What is set later. A `number` that starts as a whole number stays one, so its rows are not here. */
const WRITES = TABLE.filter(([type]) => !type.includes('number')).flatMap(([type, values], row) => {
  const updates = type === 'Double' ? ['(old) => old + 1', '(old) => old * FIRST', '(old) => FIRST - old', '(old) => -old', '(old) => BOX.at'] : [`(old) => (${values.at(-1)})`]

  return [...values.map((value) => `set(${value})`), ...updates.map((update) => `update(${update})`)].map((change) => ({ signal: `w${row}`, start: `signal<${type}>(${values[0]})`, change }))
})

const written = new Map(WRITES.map(({ signal, start }) => [signal, start]))

const source = `${HEAD}import { Stack, Text } from '@pyreon/primitives'
export const useTable = defineStore('table', () => {
${signals.map((signal, at) => `  const s${at} = ${signal}`).join('\n')}
  return { ${signals.map((_, at) => `s${at}`).join(', ')} }
})
export const useWrites = defineStore('writes', () => {
${[...written].map(([signal, start]) => `  const ${signal} = ${start}`).join('\n')}
${WRITES.map(({ signal, change }, at) => `  const set${at} = (): void => { ${signal}.${change} }`).join('\n')}
  return { ${[...written.keys(), ...WRITES.map((_, at) => `set${at}`)].join(', ')} }
})
export function App() {
  const writes = useWrites()
${WRITES.map(({ signal, change }, at) => `  const change${at} = (): void => { writes.store.${signal}.${change} }`).join('\n')}
  return <Stack><Text>x</Text></Stack>
}
`

const compiler = createCompiler({ plugins: [reactivityPlugin, storePlugin] })
const emitted = (target: 'swift' | 'kotlin', text: string = source): string => compiler.transform(text, { target, filename: 'table.tsx' }).code
const options = { augment: [storePlugin.stubs] }

/** The line of a signal with its name left out. */
function lineOf(target: 'swift' | 'kotlin', signal: string): string | undefined {
  const name = `var s${signals.indexOf(signal)}`

  return emitted(target).split('\n').map((line) => line.trim()).find((line) => new RegExp(`^${name}\\b`).test(line))?.slice(name.length)
}

describe('the values of a signal of a store on iOS and Android', () => {
  it.each([
    ['signal<Double>(60 * 5)', ' by mutableStateOf<Double>((60L * 5L).toDouble())', ': Double = Double(60 * 5)'],
    ['signal<Double>(BOX.at)', ' by mutableStateOf<Double>((BOX.at).toDouble())', ': Double = Double(BOX.at)'],
    ['signal<Double | undefined>(maybe())', ' by mutableStateOf<Double?>((maybe())?.toDouble())', ': Double? = (maybe()).map { Double($0) }'],
    ['signal<number | null>(0.5)', ' by mutableStateOf<Double?>(0.5)', ': Double? = 0.5'],
    ['signal<number | null>(3)', ' by mutableStateOf<Long?>(3L)', ': Int? = 3'],
    ['signal<Array<Double>>([...STEPS, 3])', ' by mutableStateOf<List<Double>>((STEPS).map { it.toDouble() } + listOf(3.0))', ': [Double] = (STEPS).map { Double($0) } + [3.0]'],
    ['signal<Record<string, Double>>({ a: FIRST, b: 60 * 5 })', ' by mutableStateOf<MutableMap<String, Double>>(mutableMapOf("a" to (FIRST).toDouble(), "b" to (60L * 5L).toDouble()))', ': PyreonMap<String, Double> = PyreonMap<String, Double>([("a", Double(FIRST)), ("b", Double(60 * 5))])'],
  ])('%s', (signal, kotlin, swift) => {
    expect(lineOf('kotlin', signal)).toBe(kotlin)
    expect(lineOf('swift', signal)).toBe(swift)
  })

  it.each([
    ['at.set(0)', 'at = 0.0', 'at = 0.0'],
    ['at.set(BOX.at)', 'at = (BOX.at).toDouble()', 'at = Double(BOX.at)'],
    ['at.update((old) => old + 1)', 'at = at + 1L', 'at = at + Double(1)'],
    ['all.set([FIRST, 0.5])', 'all = listOf((FIRST).toDouble(), 0.5)', 'all = [Double(FIRST), 0.5]'],
    ['all.set(null)', 'all = null', 'all = nil'],
    ["mode.update((old) => (old === 'dark' ? 'light' : 'dark'))", 'mode = (if (mode == Mode.dark) Mode.light else Mode.dark)', 'mode = (mode == .dark ? .light : .dark)'],
  ])('%s in an action and in a component', (change, kotlin, swift) => {
    const text = `${HEAD}import { Stack } from '@pyreon/primitives'
export const useS = defineStore('s', () => { const at = signal<Double>(1); const all = signal<Double[] | null>([]); const mode = signal<Mode>('light'); const go = () => { ${change} }; return { at, all, mode, go } })
export function App() { const s = useS(); const go = () => { s.store.${change} }; return <Stack onPress={go} /> }`
    const inApp = (root: string, line: string): string => `${root}.${line.replace(/(?<=[ (])(?=at |mode )/, `${root}.`)}`
    const lines = (target: 'swift' | 'kotlin'): string[] => emitted(target, text).split('\n').map((line) => line.trim())
    expect(lines('kotlin')).toEqual(expect.arrayContaining([kotlin, inApp('PyreonStore_s', kotlin)]))
    expect(lines('swift')).toEqual(expect.arrayContaining([swift, inApp('PyreonStore_s.shared', swift)]))
  })

  it('a value that the parser cannot read keeps the type that it has', () => {
    const { code } = compiler.transform(`${HEAD}export const useS = defineStore('s', () => { const m = signal<Map<string, Double>>(new Map<string, Double>()); return { m } })`, { target: 'kotlin', filename: 's.tsx' })
    expect(code).toContain('var m by mutableStateOf("")')
  })

  const all = `builds all ${signals.length + 2 * WRITES.length}`
  describe.skipIf(!isSwiftcAvailable())('swiftc', () => {
    it(all, () => expect(validateSwiftWithStubs(emitted('swift'), options).error ?? '').toBe(''), 180_000)
  })
  describe.skipIf(!isKotlincAvailable())('kotlinc', () => {
    it(all, () => expect(validateKotlin(emitted('kotlin'), options).error ?? '').toBe(''), 180_000)
  })
})
