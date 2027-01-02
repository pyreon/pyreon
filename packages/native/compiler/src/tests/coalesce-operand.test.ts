// The operand grouping of a `??` / `?:` the compiler builds itself (coalesce-operand.ts): parenthesized only where the
// operand's own top-level operator binds looser than the coalescing operator, never inside a bracket, closure or string.
import { describe, expect, it } from 'vitest'
import { kotlinElvisOperand, kotlinMapPair, swiftCoalesceOperand } from '../coalesce-operand'

describe('swiftCoalesceOperand', () => {
  it('groups a ternary, comparison, equality, && and || at the top level', () => {
    for (const code of ['n > 0 ? n : 0', 'a == b', 'a != b', 'n >= 3', 'a && b', 'a || b', 'x === y']) {
      expect(swiftCoalesceOperand(code)).toBe(`(${code})`)
    }
  })
  it('leaves tighter operators, brackets, closures and strings alone', () => {
    for (const code of ['a + b', 'xs.count', '(a > b)', 'f(a > b)', 'xs.map { $0 > 1 }', '"a > b"', '"\\(a ? 1 : 2)"', '[a: b]', 'a ?? b', 'x as? Int']) {
      expect(swiftCoalesceOperand(code)).toBe(code)
    }
  })
  it('reads past an escaped quote and an interpolation holding a string', () => {
    expect(swiftCoalesceOperand('"\\"" + "\\(f("x > y"))"')).toBe('"\\"" + "\\(f("x > y"))"')
    expect(swiftCoalesceOperand('"\\"" == s')).toBe('("\\"" == s)')
  })
})

describe('kotlinElvisOperand', () => {
  it('groups comparison, equality, && / ||, in and is at the top level', () => {
    for (const code of ['a == b', 'n > 0', 'a && b', 'a || b', 'x in xs', 'x is String', 'x !in xs']) {
      expect(kotlinElvisOperand(code, 'right')).toBe(`(${code})`)
    }
  })
  it('groups a left operand that runs to the end (if / when / try), not a right one', () => {
    expect(kotlinElvisOperand('if (c) a else b', 'left')).toBe('(if (c) a else b)')
    expect(kotlinElvisOperand('if (c) a else b', 'right')).toBe('if (c) a else b')
  })
  it('reads past a character literal holding a bracket or a quote', () => {
    expect(kotlinElvisOperand("s.padStart(3, '(') == \"((a\"", 'right')).toBe("(s.padStart(3, '(') == \"((a\")")
    expect(kotlinElvisOperand("s.padStart(3, ')') == \"))a\"", 'right')).toBe("(s.padStart(3, ')') == \"))a\")")
    expect(kotlinElvisOperand("s.indexOf('\\'') > 0", 'right')).toBe("(s.indexOf('\\'') > 0)")
  })
  it('leaves tighter operators, lambdas and templates alone', () => {
    for (const code of ['a + b', 'xs.size', 'xs.count { it > 1 }', '"${a > b}"', '"\\${a} == b"', 'a ?: b', 'x as Long']) {
      expect(kotlinElvisOperand(code, 'right')).toBe(code)
    }
  })
})

describe('kotlinMapPair', () => {
  it('groups a key and a value whose own operator binds looser than `to`', () => {
    for (const code of ['n > 1L', 'a == b', 'a && b', 'a || b', 'x in xs', 'x is String', 'a ?: b', 'when (x) { else -> 1L } > 0L']) {
      expect(kotlinMapPair('"k"', code)).toBe(`"k" to (${code})`)
      expect(kotlinMapPair(code, '1L')).toBe(`(${code}) to 1L`)
    }
  })
  it('groups a key that runs to the end (if / when / try), not a value', () => {
    for (const code of ['if (c) 1L else 2L', 'when (x) { else -> 1L }', 'try { f() } catch (e: Exception) { 0L }']) {
      expect(kotlinMapPair(code, '1L')).toBe(`(${code}) to 1L`)
      expect(kotlinMapPair('"k"', code)).toBe(`"k" to ${code}`)
    }
    expect(kotlinMapPair('"k"', 'if (c) n > 1L else m > 1L')).toBe('"k" to if (c) n > 1L else m > 1L')
  })
  it('leaves tighter operators, calls, lambdas, templates and grouped code alone', () => {
    for (const code of ['a + b', '-1L', '!a', 'x as Long', 'f(a > b)', '{ n: Long -> n > 1L }', '"${a > b}"', '(a ?: b)', 'ifReady()']) {
      expect(kotlinMapPair(code, code)).toBe(`${code} to ${code}`)
    }
  })
})
