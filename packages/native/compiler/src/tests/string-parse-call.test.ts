// String predicate methods + numeric parse globals.
//
// startsWith/endsWith: valid Kotlin String methods, but not Swift ones, and
// Swift's own hasPrefix/hasSuffix compare visible characters where the web
// compares code units — so Swift calls the runtime's helpers.
// parseInt/parseFloat: global functions with no native equivalent on
// either target → Swift `Int(s) ?? 0` / `Double(s) ?? 0`, Kotlin
// `(s).toIntOrNull() ?: 0` / `(s).toDoubleOrNull() ?: 0.0` (the `?? 0`
// default stands in for JS's NaN-on-failure, which has no native analog).
// All four currently emitted silent-invalid; common in real apps
// (search filters, parsing user/text input).

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = (expr: string) =>
  `import { signal, computed } from '@pyreon/reactivity'
export function C() { const s = signal('Hello'); const out = computed(() => ${expr}); return out }`

describe('startsWith / endsWith (Swift mapping)', () => {
  it('Swift: startsWith → pyreonStartsWith', () => {
    const out = transform(SRC("s().startsWith('He')"), { target: 'swift' }).code
    expect(out).toContain('.pyreonStartsWith("He")')
    expect(out).not.toContain('.startsWith(')
  })
  it('Swift: endsWith → pyreonEndsWith', () => {
    const out = transform(SRC("s().endsWith('lo')"), { target: 'swift' }).code
    expect(out).toContain('.pyreonEndsWith("lo")')
    expect(out).not.toContain('.endsWith(')
  })
  it('Kotlin: startsWith / endsWith stay verbatim (valid Kotlin)', () => {
    expect(transform(SRC("s().startsWith('He')"), { target: 'kotlin' }).code).toContain(
      '.startsWith("He")',
    )
  })
})

describe('parseInt / parseFloat globals', () => {
  // A string argument goes through the runtimes' ECMAScript parsers (PyreonNumber.swift / .kt), executed against
  // the web's own answers in native-platform-globals.test.ts.
  it('Swift: parseInt → (pyreonParseInt(x) ?? 0); parseFloat → pyreonParseFloat(x)', () => {
    expect(transform(SRC("parseInt('42')"), { target: 'swift' }).code).toContain('(pyreonParseInt("42") ?? 0)')
    expect(transform(SRC("parseFloat('3.14')"), { target: 'swift' }).code).toContain('pyreonParseFloat("3.14")')
  })
  it('Kotlin: parseInt → (pyreonParseInt(x) ?: 0L); parseFloat → pyreonParseFloat(x)', () => {
    expect(transform(SRC("parseInt('42')"), { target: 'kotlin' }).code).toContain('(pyreonParseInt("42") ?: 0L)')
    expect(transform(SRC("parseFloat('3.14')"), { target: 'kotlin' }).code).toContain('pyreonParseFloat("3.14")')
  })
  it('neither emits the bare parseInt/parseFloat call', () => {
    expect(transform(SRC("parseInt('42')"), { target: 'swift' }).code).not.toContain('parseInt(')
    expect(transform(SRC("parseFloat('3.14')"), { target: 'kotlin' }).code).not.toContain(
      'parseFloat(',
    )
  })
})
