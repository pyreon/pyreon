// A pattern in a function body that is not flat: a nested one, a default and the rest of a list give each name its value,
// and the rest of an object stops the build with what to write. No name is left without a declaration.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const wrap = (body: string) =>
  `import { signal, computed } from '@pyreon/reactivity'\n` +
  `import { Stack, Text } from '@pyreon/primitives'\n` +
  `export function App(){\n${body}\n  return (<Stack><Text>{x()}</Text></Stack>)\n}`

const TARGETS = ['swift', 'kotlin'] as const

describe('a pattern in a function body', () => {
  it.each(TARGETS)('nested: `const { a: { b } } = o()` declares `b` (%s)', (target) => {
    const r = transform(wrap(`const o=signal({a:{b:1}}); const x=computed(()=>{const {a:{b}}=o();return b})`), { target })
    expect(r.warnings).toEqual([])
    expect(r.code).toMatch(/\b(?:let|val) b = \S+\.a\.b\b|\b(?:let|val) b = \S+\.b\b/)
  })

  it.each(TARGETS)('the rest of a list: `const [a, ...r] = xs()` declares both (%s)', (target) => {
    const r = transform(wrap(`const xs=signal([1,2,3]); const x=computed(()=>{const [a,...r]=xs();return r.length + a})`), { target })
    expect(r.warnings).toEqual([])
    expect(r.code).toMatch(/\b(?:let|val) r = /)
  })

  it.each(TARGETS)('a default: `const { a = 1 } = o()` declares `a` (%s)', (target) => {
    const r = transform(wrap(`const o=signal<{a?:number;b:number}>({b:2}); const x=computed(()=>{const {a=1}=o();return a})`), { target })
    expect(r.warnings).toEqual([])
    expect(r.code).toMatch(target === 'swift' ? /\blet a = \(\S+\.a \?\? 1\)/ : /\bval a = \(\S+\.a \?: 1L\)/)
  })

  it.each(TARGETS)('the rest of an object stops the build (%s)', (target) => {
    const body = `const o=signal({a:1,b:2}); const x=computed(()=>{const {a,...r}=o();return a})`
    expect(() => transform(wrap(body), { target })).toThrow(/Take the fields one by one: `const b = o\.a\.b`/)
  })

  it.each([
    ['of an object', `const o=signal({x:1,y:2}); const x=computed(()=>{const {x,y}=o();return x+y})`],
    ['of a list', `const xs=signal([1,2]); const x=computed(()=>{const [a,b]=xs();return a+b})`],
  ])('a flat one %s says nothing', (_name, body) => {
    for (const target of TARGETS) expect(transform(wrap(body), { target }).warnings, target).toEqual([])
  })
})
