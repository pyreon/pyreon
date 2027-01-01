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
type Mode = 'light' | 'dark'
interface Account { id: string }

export const useAuth = defineStore('auth', () => {
  const token = signal<string | null>(null)
  const name = signal<string | undefined>(undefined)
  const accounts = signal<Account[] | null>(null)
  const note = signal<string | null>('new')
  const balance = signal<Double>(0)
  const mode = signal<Mode>('light')
  const visits = signal(0)
  const signIn = (value: string, all: Account[]) => {
    token.set(value)
    name.set(value)
    accounts.set(all)
    note.set(null)
    balance.set(0.5)
    mode.set('dark')
    visits.set(visits() + 1)
  }
  return { token, name, accounts, note, balance, mode, visits, signIn }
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
    ['mode', 'Mode', 'Mode.light', '.light'],
  ])('`%s` is a %s', (name, type, kotlin, swift) => {
    expect(code.kotlin).toContain(`var ${name} by mutableStateOf<${type}>(${kotlin})`)
    expect(code.swift).toContain(`var ${name}: ${type.replace('List<Account>', '[Account]')} = ${swift}`)
  })

  it('leaves the type out where the first value has it', () => expect(code.kotlin).toContain('var visits by mutableStateOf(0L)'))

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
