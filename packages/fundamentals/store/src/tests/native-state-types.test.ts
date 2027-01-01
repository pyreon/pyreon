// @vitest-environment node
// A signal of a store keeps its declared type on iOS and Android, whatever it starts with. Run through the real
// `pyreon-native check` with the store's own plugin, and compiled by `swiftc` and `kotlinc` where they are installed.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCompiler, type EmitOptions, type NativeCompiler } from '@pyreon/native-compiler'
import { reactivityPlugin } from '@pyreon/reactivity/native-plugin'
import storePlugin from '../native-plugin'

/** `pyreon-native check` and the two compilers, by their paths: the types of this package do not include those of Node. */
type Check = (options: { source: string; compiler: Pick<NativeCompiler, 'transform'> }) => { findings: { target: string; message: string }[] }
type Validate = (code: string, options: { augment: unknown[] }) => { ok: boolean; error?: string }
interface Validators { isSwiftcAvailable(): boolean; isKotlincAvailable(): boolean; validateSwiftWithStubs: Validate; validateKotlin: Validate }
const native = join(import.meta.dirname, '../../../../native')
const { check } = (await import(join(native, 'cli/src/check.ts'))) as { check: Check }
const { isKotlincAvailable, isSwiftcAvailable, validateKotlin, validateSwiftWithStubs } = (await import(join(native, 'compiler/src/validate.ts'))) as Validators

const STORE = `import { signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'

type Double = number
type Float = number
type Mode = 'light' | 'dark'
interface Account { id: string }
const FIRST = 3
const STEPS = [1, 2]

export const useAuth = defineStore('auth', () => {
  const token = signal<string | null>(null)
  const name = signal<string | undefined>(undefined)
  const accounts = signal<Account[] | null>(null)
  const note = signal<string | null>('new')
  const balance = signal<Double>(0)
  const limit = signal<Double>(60 * 5)
  const start = signal<Double>(FIRST)
  const least = signal<Double | null>(-FIRST)
  const levels = signal<Double[]>([60 * 5, FIRST, 0.5])
  const steps = signal<Double[] | null>(STEPS)
  const share = signal<Float>(0.5)
  const rows = signal<Double[]>([...STEPS])
  const mode = signal<Mode>('light')
  const visits = signal(0)
  const signIn = (value: string, all: Account[]) => {
    token.set(value)
    name.set(value)
    accounts.set(all)
    note.set(null)
    balance.set(0.5)
    limit.set(0.5)
    start.set(limit())
    least.set(null)
    levels.set([0.5])
    steps.set(levels())
    share.set(0.25)
    rows.set(levels())
    mode.set('dark')
    visits.set(visits() + 1)
  }
  return { token, name, accounts, note, balance, limit, start, least, levels, steps, share, rows, mode, visits, signIn }
})
`

const options = { augment: [storePlugin.stubs] }

describe('a signal of a store on iOS and Android', () => {
  const code = { swift: '', kotlin: '' }
  let findings: string[] = []

  beforeAll(() => {
    const source = mkdtempSync(join(tmpdir(), 'pyreon-store-types-'))
    const compiler = createCompiler({ plugins: [reactivityPlugin, storePlugin] })
    writeFileSync(join(source, 'auth.tsx'), STORE)
    const transform = (text: string, emit: EmitOptions) => {
      const result = compiler.transform(text, emit)
      code[emit.target] = result.code

      return result
    }
    findings = check({ source, compiler: { transform } }).findings.map((finding) => `${finding.target}: ${finding.message}`)
    rmSync(source, { recursive: true, force: true })
  })

  it('has nothing to report', () => expect(findings).toEqual([]))

  it.each([
    ['token', 'String?', 'null', 'nil'],
    ['name', 'String?', 'null', 'nil'],
    ['accounts', 'List<Account>?', 'null', 'nil'],
    ['note', 'String?', '"new"', '"new"'],
    ['balance', 'Double', '0.0', '0.0'],
    ['limit', 'Double', '(60L * 5L).toDouble()', 'Double(60 * 5)'],
    ['start', 'Double', '(FIRST).toDouble()', 'Double(FIRST)'],
    ['least', 'Double?', '(pyreonNeg(FIRST)).toDouble()', 'Double(pyreonNeg(FIRST))'],
    ['steps', 'List<Double>?', '(STEPS).map { it.toDouble() }', '(STEPS).map { Double($0) }'],
    ['mode', 'Mode', 'Mode.light', '.light'],
  ])('`%s` is a %s', (name, type, kotlin, swift) => {
    expect(code.kotlin).toContain(`var ${name} by mutableStateOf<${type}>(${kotlin})`)
    expect(code.swift).toContain(`var ${name}: ${type.replace(/List<(\w+)>/, '[$1]')} = ${swift}`)
  })

  it('converts each whole number of a list', () => {
    expect(code.kotlin).toContain('var levels by mutableStateOf(listOf((60L * 5L).toDouble(), (FIRST).toDouble(), 0.5))')
    expect(code.swift).toContain('var levels: [Double] = [Double(60 * 5), Double(FIRST), 0.5]')
  })

  it('leaves the type out where the first value has it', () => {
    expect(code.kotlin).toContain('var visits by mutableStateOf(0L)')
    expect(code.kotlin).toContain('var share by mutableStateOf(0.5)')
  })

  describe.skipIf(!isSwiftcAvailable())('swiftc', () => {
    it('compiles with swiftc', () => {
      const result = validateSwiftWithStubs(code.swift, options)
      expect(result.ok, result.error).toBe(true)
    }, 180_000)
  })

  describe.skipIf(!isKotlincAvailable())('kotlinc', () => {
    it('compiles with kotlinc', () => {
      const result = validateKotlin(code.kotlin, options)
      expect(result.ok, result.error).toBe(true)
    }, 180_000)
  })
})
