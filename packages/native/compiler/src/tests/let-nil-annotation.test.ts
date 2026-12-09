// `let tag: string | undefined = undefined` declares an optional local initialised to nil. Swift's bare `nil` has no
// type of its own, so the annotation must stay: `var tag = nil` does not compile ("'nil' requires a contextual type").
// Kotlin always kept it.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const SRC = `export function f(n: number) { let tag: string | undefined = undefined; if (n > 1) tag = 'x'; return tag ?? '' }
export function g(n: number) { let tag: string | null = null; if (n > 1) tag = 'x'; return tag ?? '' }
`

const decls = (target: 'swift' | 'kotlin'): string[] =>
  (transform(SRC, { target }).code ?? '').split('\n').filter((l) => /(var|val) tag/.test(l)).map((l) => l.trim())

describe('a local declared optional and initialised to nil keeps its annotation', () => {
  it('swift', () => {
    expect(decls('swift')).toEqual(['var tag: String? = nil', 'var tag: String? = nil'])
  })

  it('kotlin', () => {
    expect(decls('kotlin')).toEqual(['var tag: String? = null', 'var tag: String? = null'])
  })
})
