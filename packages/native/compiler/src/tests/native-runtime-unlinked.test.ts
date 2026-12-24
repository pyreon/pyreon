/**
 * The real-SDK typecheck (`validateSwiftTypecheck`, the CLI's `--typecheck`) links the runtime helpers an emit names
 * from `@pyreon/native-runtime-swift`. When that package is missing, or the installed copy is older than the compiler
 * and lacks a helper, nothing was linked and swiftc reported a bare `cannot find 'pyreonAdd' in scope` against an emit
 * that is correct — read as a compiler bug on a helper-only file. The typecheck now names the helper and the fix.
 */
import { describe, expect, it } from 'vitest'
import { _swiftRuntimeSourcesDir, _unlinkedSwiftRuntime } from '../validate'

const ADD = 'func total(_ a: Double, _ b: Int) -> Double { pyreonAdd(a, b) }'

describe('a runtime helper the SDK typecheck cannot link fails by name', () => {
  it('runtime not found: names the helper and the package', () => {
    const res = _unlinkedSwiftRuntime(ADD, undefined)
    expect(res?.ok).toBe(false)
    expect(res?.error).toMatch(/uses pyreonAdd from @pyreon\/native-runtime-swift, which was not found/)
  })

  it('runtime older than the compiler: the file lacks the helper', () => {
    const old = (path: string): string | undefined =>
      path.endsWith('PyreonNumber.swift') ? 'public func pyreonNumberString(_ v: Double) -> String { "" }\n' : undefined
    const res = _unlinkedSwiftRuntime(ADD, '/rt', old)
    expect(res?.error).toMatch(/pyreonAdd from @pyreon\/native-runtime-swift, but the installed copy at \/rt does not declare it/)
  })

  it('this checkout links every helper it names; a source that names none needs no runtime', () => {
    expect(_unlinkedSwiftRuntime(ADD, _swiftRuntimeSourcesDir())).toBeUndefined()
    expect(_unlinkedSwiftRuntime('func f() -> Int { 1 }', undefined)).toBeUndefined()
    expect(_unlinkedSwiftRuntime('func pyreonAdd(_ a: Int, _ b: Int) -> Int { a + b }\nlet x = pyreonAdd(1, 2)', undefined)).toBeUndefined()
  })
})
