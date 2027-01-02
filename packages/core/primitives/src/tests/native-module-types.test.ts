// @vitest-environment node
// The type argument of `useNativeModule<T>('Cleaner')` gives the results of its methods a type on iOS and Android. Run
// through the real `pyreon-native check` with the plugin of this package, and compiled by `swiftc` and `kotlinc`, beside a
// class as an app has it, where they are installed.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCompiler, type EmitOptions, type NativeCompiler } from '@pyreon/native-compiler'
import { isKotlincAvailable, isSwiftcAvailable, validateKotlinFiles, validateSwiftFilesWithStubs } from '@pyreon/native-compiler/validators'
import { reactivityPlugin } from '@pyreon/reactivity/native-plugin'
import primitivesPlugin from '../native-plugin'

/** `pyreon-native check`, by its path: `@pyreon/native-cli` is no dependency of this package. */
type Check = (options: { source: string; compiler: Pick<NativeCompiler, 'transform'> }) => { findings: { target: string; message: string }[] }
const { check } = (await import(join(import.meta.dirname, '../../../../native/cli/src/check.ts'))) as { check: Check }

const compiler = createCompiler({ plugins: [reactivityPlugin, primitivesPlugin] })

/** An app that reads `read` of its native module in a computed, checked: what is reported, and the code of each platform. */
function run(type: string, read: string, top = '') {
  const source = mkdtempSync(join(tmpdir(), 'pyreon-module-types-'))
  const code = { swift: '', kotlin: '' }
  writeFileSync(
    join(source, 'Clean.tsx'),
    `import { Text, useNativeModule } from '@pyreon/primitives'
import { computed, signal } from '@pyreon/reactivity'
type Double = number
${top}
export function Clean() {
  const cleaner = useNativeModule<${type}>('Cleaner')
  const raw = signal('a')
  const value = computed(() => ${read})
  const same = computed(() => value() === value())
  return <Text>{same() ? raw() : 'other'}</Text>
}
`,
  )
  const transform = (text: string, options: EmitOptions) => {
    const result = compiler.transform(text, options)
    code[options.target] = result.code

    return result
  }
  const findings = check({ source, compiler: { transform } }).findings.map((finding) => finding.message)
  rmSync(source, { recursive: true, force: true })

  return { findings, ...code, type: /private var value: (.+?) \{/.exec(code.swift)?.[1] }
}

const CLEAN = '{ clean: (value: string) => string }'

describe('the result of a native module has the type of the type argument', () => {
  it.each([
    ['written in the call', CLEAN, ''],
    ['written as a method', '{ clean(value: string): string }', ''],
    ['an interface', 'Cleaner', 'interface Cleaner { clean(value: string): string }'],
    ['a type', 'Cleaner', 'export type Cleaner = { clean: (value: string) => string }'],
    ['two types joined', 'Cleaner', 'type Base = { clean(value: string): string }\ntype Cleaner = Base & { stop(): void }'],
  ])('%s', (_name, type, top) => {
    expect(run(type, 'cleaner.clean(raw())', top)).toMatchObject({ findings: [], type: 'String' })
  })

  it.each([
    ['a number', '{ count(): number }', 'cleaner.count()', 'Int'],
    ['a fractional number', '{ level(): Double }', 'cleaner.level()', 'Double'],
    ['a value that can be absent', '{ last(): string | null }', 'cleaner.last()', 'String?'],
    ['a list', '{ all(): string[] }', 'cleaner.all()', '[String]'],
    ['a union of texts written in place', "{ mode(): 'on' | 'off' }", 'cleaner.mode()', 'String'],
    ['a property', '{ version: string }', 'cleaner.version', 'String'],
    ['an object of the file', '{ result(): Cleaned }', 'cleaner.result()', 'Cleaned'],
    ['the awaited value of a promise', '{ clean(): Promise<boolean> }', 'cleaner.clean()', 'Bool'],
  ])('%s', (_name, type, read, swift) => {
    expect(run(type, read, 'interface Cleaned { left: number }').type).toBe(swift)
  })

  it.each([
    ['an object written in place', '{ result(): { left: number } }', 'cleaner.result()'],
    ['a named union', '{ mode(): Mode }', 'cleaner.mode()'],
    ['a type parameter', '{ get<T>(key: string): T }', "cleaner.get('a')"],
    ['a method with a second form', '{ get(key: string): string; get(key: number): Other }', "cleaner.get('a')"],
    ['a method that can be missing', '{ clean?: () => string }', 'cleaner.clean()'],
    ['a type that refers to itself', 'Loop', 'cleaner.clean()'],
  ])('%s has more than one native type, so none is chosen', (_name, type, read) => {
    const { findings, type: swift } = run(type, read, "type Mode = 'on' | 'off'\ntype Loop = Loop & { stop(): void }")
    expect(swift).toBe('Any')
    expect(findings.join('\n')).toContain('The computed `value` has a type the compiler could not infer')
  })

  it('does not rename the generated types of the file', () => {
    const typed = run(CLEAN, '[{ id: raw() }]').swift
    expect(typed).toContain('__Obj')
    expect(typed.match(/__Obj\w+/)?.[0]).toBe(run('{ clean: (value: string) => void }', '[{ id: raw() }]').swift.match(/__Obj\w+/)?.[0])
  })

  describe.skipIf(!isSwiftcAvailable())('swiftc', () => {
    it('compiles with swiftc beside the class of the app', () => {
      const app = 'final class Cleaner { func clean(_ value: String) -> String { value } }'
      const result = validateSwiftFilesWithStubs([run(CLEAN, 'cleaner.clean(raw())').swift, app])
      expect(result.ok, result.error).toBe(true)
    }, 180_000)
  })

  describe.skipIf(!isKotlincAvailable())('kotlinc', () => {
    it('compiles with kotlinc beside the class of the app', () => {
      const app = 'class Cleaner(private val context: Context) { fun clean(value: String): String = value }'
      const result = validateKotlinFiles([run(CLEAN, 'cleaner.clean(raw())').kotlin, app])
      expect(result.ok, result.error).toBe(true)
    }, 180_000)
  })
})
