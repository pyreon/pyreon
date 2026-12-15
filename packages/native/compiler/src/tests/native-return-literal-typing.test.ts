// The return type of an un-annotated helper, and the type of an object literal a function builds and changes.
//
// #5079 — `const q: Q = { … }; return q` typed the function by the FIRST struct with the literal's field names
// (`-> P`) around a body that returns a `Q`: neither target compiled. The local's annotation is its type. A returned
// LITERAL (`return { id, tag: null }`) is named by the struct whose properties declare the nils it writes (`Q`, whose
// `tag` holds `null`), not the first one (`P`, whose `tag?` reads the `null` as an absent key).
//
// #5111 — a helper returning a literal that matches no declared struct (`return { id: 'i' }`) had no return type the
// inference could name: it was dropped with a warning and every caller failed to build. It now returns a struct of
// its own, lifted like an annotated inline return type (`MkOwnResult`).
//
// #5128 — `const o = { … }; o.tag = x` bound a struct VALUE with Swift `let` (the write does not compile), and the
// synthesized field ignored the `as string | null` cast that says the field later holds a nil (`String`, so the
// write did not compile on either target). With the cast read, a literal whose names match declared structs is the
// one that holds that nil (`Q`), as a returned literal is.
//
// Every case runs as JavaScript and through PMTC on both targets with the real toolchains, and the results must agree.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'

const CORPUS = `
export interface P { id: string; tag?: string }
export interface Q { id: string; tag: string | null }
function mkQ(n: number) { const q: Q = { id: 'q' + n, tag: null }; return q }
function mkQv(n: number) { const q: Q = { id: 'v' + n, tag: 'x' }; return q }
function mkLit(n: number) { return { id: 'l' + n, tag: null } }
function mkOwn(v: string) { return { id: v, size: v.length } }
function mkNested(v: string) { return { name: v, inner: { ok: v.length > 1 } } }
function tagged(x: string | null) { const o = { id: 'i', tag: 'a' as string | null }; o.tag = x; return o.tag ?? 'none' }
function noted(x: string | null) { const o = { label: 'i', note: 'a' as string | null }; o.note = x; return o.note ?? 'none' }
function counter(start: number) { const o = { n: start }; o.n = o.n + 2; o.n++; return o.n }
function retag(x: string) { const q: Q = { id: 'r', tag: null }; q.tag = x; return q }
export function c_declared_local(): string { const q = mkQ(1); return q.id + ',' + (q.tag === null ? 'null' : 'other') }
export function c_declared_local_no_nil(): string { const q = mkQv(3); return q.id + ',' + (q.tag ?? 'none') }
export function c_returned_literal(): string { const q = mkLit(2); return q.id + ',' + (q.tag === null ? 'null' : 'other') }
export function c_own_struct(): string { const r = mkOwn('abc'); return r.id + r.size }
export function c_nested_own(): string { const r = mkNested('n'); return r.name + (r.inner.ok ? 'yes' : 'no') }
export function c_property_write(): string { return tagged(null) + ',' + tagged('z') }
export function c_synthesized_cast(): string { return noted(null) + ',' + noted('w') }
export function c_counter(): string { return String(counter(1)) }
export function c_declared_write(): string { return retag('t').tag ?? 'none' }
`

describe('return and literal typing (#5079, #5111, #5128)', () => {
  it('the corpus is what it claims', () => {
    expect(runWeb(CORPUS)).toEqual(['q1,null', 'v3,x', 'l2,null', 'abc3', 'nno', 'none,z', 'none,w', '4', 't'])
  })

  it('types each helper by what it returns, and nothing warns', () => {
    const swift = emitCorpus(CORPUS, 'swift')
    const kotlin = emitCorpus(CORPUS, 'kotlin')
    // The component walk's "Component tagged: a top-level reassignment isn't emitted" is a false warning on a helper,
    // removed separately (it is classified before the walk's warnings are kept); it is about the walk, not the emit.
    const real = (ws: string[]): string[] => ws.filter((w) => !/^Component \w+: a top-level reassignment/.test(w))
    expect(real(swift.warnings)).toEqual([])
    expect(real(kotlin.warnings)).toEqual([])
    expect(swift.code).toContain('func mkQ(_ n: Int) -> Q')
    // Its literal writes no nil, so `P` (declared first) holds it too: only the annotation says `Q`.
    expect(swift.code).toContain('func mkQv(_ n: Int) -> Q')
    expect(kotlin.code).toContain('fun mkQv(n: Long): Q')
    expect(swift.code).toContain('func mkLit(_ n: Int) -> Q')
    expect(swift.code).toContain('func mkOwn(_ v: String) -> MkOwnResult')
    expect(swift.code).toContain('func mkNested(_ v: String) -> MkNestedResult')
    expect(kotlin.code).toContain('fun mkQ(n: Long): Q')
    expect(kotlin.code).toContain('fun mkLit(n: Long): Q')
    expect(kotlin.code).toContain('fun mkOwn(v: String): MkOwnResult')
    // `{ id, tag: 'a' as string | null }` is the `Q` that holds the `null`, not the `P` declared first.
    expect(swift.code).toContain('var o = Q(id: "i", tag: "a")')
    expect(kotlin.code).toContain('val o = Q(id = "i", tag = "a")')
    expect(swift.code).toContain('var q = Q(id: "r", tag: nil)')
    // A synthesized struct's field takes the cast's optional type.
    expect(swift.code).toMatch(/var o = __Obj\w+\(label: "i", note: "a"\)/)
    expect(swift.code).toMatch(/var note: String\? = nil/)
    expect(kotlin.code).toMatch(/var note: String\? = null/)
  })

  it.runIf(canRunSwift())('Swift: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runSwift(CORPUS))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlinLite())('Kotlin: the web results', () => {
    expect(mismatches(caseNames(CORPUS), runWeb(CORPUS), runKotlinLite(CORPUS))).toEqual([])
  }, 600_000)
})
