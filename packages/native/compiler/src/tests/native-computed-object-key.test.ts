// Computed object keys `{ [expr]: v }` — silent MIS-EMIT → NAMED warning.
//
// A computed-key property has `computed: true` and its `key` is the key
// EXPRESSION, not a static name. Pre-fix the ObjectExpression parser matched
// an identifier-keyed computed prop via `p.key?.name` and used the VARIABLE
// NAME as the struct field: `{ [k]: 1 }` (k a var) emitted `__Obj0(k: 1)`, and
// a downstream `o.a` / `o[k]` read missed the field — a clean-PARSE mis-emit
// (`swiftc -parse` accepts it; only `-typecheck`/device catches the wrong
// field). A native struct/data-class needs static field names, so a computed
// key that is only known at runtime has no faithful lowering → now a NAMED
// warning (never the silent wrong field). A key that is a constant of the file
// or of the component is that field. Static keys, string-literal-free object
// literals, and object spreads are untouched.
//
// Bisect-verified by reverting the `p.computed === true` guard — the computed
// key silently re-emits the variable name as the field.

import { describe, expect, it } from 'vitest'
import { transform } from '../index'

describe('computed object keys — NAMED warning (was a silent wrong-field mis-emit)', () => {
  it.each([
    ['a prop', `export function App(props: { k: string }) { const k = props.k; const o = { [k]: 1 }; return <Text>{String(o)}</Text> }`],
    ['a variable that changes', `export function App() { let k = "a"; k = "b"; const o = { [k]: 1 }; return <Text>{String(o)}</Text> }`],
    ['a prop under the name of a constant', `const k = "z"\nexport function App(props: { k: string }) { const k = props.k; const o = { [k]: 1 }; return <Text>{String(o)}</Text> }`],
  ])('warns NAMED on both targets for `{ [k]: v }`, k from %s (never the silent wrong field)', (_from, src) => {
    for (const target of ['swift', 'kotlin'] as const) {
      const out = transform(src, { target })
      expect(
        (out.warnings ?? []).some((w) => w.includes('Computed object keys')),
        `${target}: ${JSON.stringify(out.warnings)}`,
      ).toBe(true)
      // the silent wrong field `k: 1` must NOT be emitted
      expect(out.code).not.toMatch(/\bk:\s*1\b/)
      expect(out.code).not.toMatch(/\bk\s*=\s*1\b/)
    }
  })

  it.each([
    ['of the component', `export function App() { const k = "a"; const o = { [k]: 1 }; return <Text>{String(o.a)}</Text> }`],
    ['of the file', `const k = "a"\nexport function App() { const o = { [k]: 1 }; return <Text>{String(o.a)}</Text> }`],
  ])('a constant %s as the key is that field — no warning', (_where, src) => {
    const [swift, kotlin] = (['swift', 'kotlin'] as const).map((target) => transform(src, { target }))
    expect([...(swift!.warnings ?? []), ...(kotlin!.warnings ?? [])].filter((w) => w.includes('Computed object keys'))).toEqual([])
    expect(swift!.code).toMatch(/let o = \w+\(a: 1\)/)
    expect(kotlin!.code).toMatch(/val o = \w+\(a = 1L\)/)
  })

  it('static keys are untouched — no warning, fields emit', () => {
    const src = `export function App() { const o = { a: 1, b: 2 }; return <Text>{String(o.a)}</Text> }`
    for (const target of ['swift', 'kotlin'] as const) {
      const out = transform(src, { target })
      expect((out.warnings ?? []).some((w) => w.includes('Computed object keys'))).toBe(false)
    }
  })

  it('object spreads are untouched — no computed-key warning', () => {
    const src = `export function App() { const t = { a: 1 }; const u = { ...t, b: 2 }; return <Text>{String(u.b)}</Text> }`
    for (const target of ['swift', 'kotlin'] as const) {
      const out = transform(src, { target })
      expect((out.warnings ?? []).some((w) => w.includes('Computed object keys'))).toBe(false)
    }
  })
})
