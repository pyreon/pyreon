/**
 * zero-content keeps its own copy of `@pyreon/zero`'s code-generation mangler
 * (`_shared/codegen-identifier.ts`) so it imports no zero internals and its
 * `@pyreon/zero` peer stays a normal range. This test runs both copies on the
 * same inputs and fails the moment they diverge: a fix to one must land in
 * both. (Test files may import `@pyreon/zero/internal`; shipped source may not
 * without an exact-version pin.)
 */
import * as zero from '@pyreon/zero/internal'
import { describe, expect, it } from 'vitest'
import * as local from '../_shared/codegen-identifier'

const NAMES = [
  'docs', 'docs-en', 'docs.en', 'docs en', 'docs_en', '2024', '', '_', '$', 'über', '日本語', 'a\u2028b',
  'class', 'default', 'new', 'eval', 'arguments', 'await', 'yield', 'let', 'static', 'enum', 'constructor',
  '__proto__', 'a"b', "a'b", 'a\\b', '</script>', 'a{b}', '${x}', 'x\ny', '🙂',
  // Every ES reserved, strict-mode and future-reserved word, plus near-misses.
  'break', 'case', 'catch', 'const', 'continue', 'debugger', 'delete', 'do', 'else', 'export', 'extends',
  'false', 'finally', 'for', 'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface',
  'null', 'package', 'private', 'protected', 'public', 'return', 'super', 'switch', 'this', 'throw', 'true',
  'try', 'typeof', 'var', 'void', 'while', 'with', 'undefined', 'NaN', 'Infinity', 'async', 'of', 'get',
  'set', 'from', 'as', 'target', 'meta',
]

describe('zero-content codegen mangler — parity with @pyreon/zero', () => {
  it('has the same reserved-word set', () => {
    expect([...local.RESERVED_BINDING_WORDS].sort()).toEqual([...zero.RESERVED_BINDING_WORDS].sort())
  })

  it('identifierPart and jsStringLiteral agree on every input', () => {
    for (const name of NAMES) {
      expect(local.identifierPart(name), name).toBe(zero.identifierPart(name))
      expect(local.jsStringLiteral(name), name).toBe(zero.jsStringLiteral(name))
    }
  })

  it('jsIdentifier agrees, including collision suffixes in call order', () => {
    const takenLocal = new Set(['_setRegistry', '__zcSlug'])
    const takenZero = new Set(['_setRegistry', '__zcSlug'])
    for (const name of [...NAMES, ...NAMES, '_setRegistry', '__zcSlug']) {
      expect(local.jsIdentifier(name, takenLocal), name).toBe(zero.jsIdentifier(name, takenZero))
    }
    expect([...takenLocal]).toEqual([...takenZero])
  })
})
