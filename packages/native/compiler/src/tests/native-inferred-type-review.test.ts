// The review inputs of the inferred-type closure (#5044, #5077, #5079, #5111, #5128), kept as differential cases: each
// runs as JavaScript and through PMTC with the real swiftc / kotlinc, and gives the web's result unless the build
// names it (a warning naming one of its own identifiers). `$` in a case is replaced by its index, so the cases share
// one program without colliding. `native-inferred-type-closure.test.ts` generates the class; these are the shapes the
// review found by hand, and the view and guard shapes that have no web result to compare.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform } from './first-party-plugins'

const CASES: readonly string[] = [
  // Declaration order does not change a helper's type (a later `b` returning a string).
  `function a$() { return b$() + 1 }
function b$() { return 'x' }
function half$() { return two$() / 4 }
function two$() { return 2 }
function countDown$(n: number) { return n <= 0 ? 0 : 1 + countDown$(n - 1) }
export function c_order$(): string { return String(a$()) + ',' + String(half$()) + ',' + String(countDown$(3)) }`,
  `function a$(n: number) { return b$(n) + 1 }
function b$(n: number) { return 'x' + n }
export function c_order_param$(): string { return a$(1) }`,
  // Every return decides a returned literal's type.
  `function mk$(n: number) { if (n > 1) { return { id: 'a' } } return { id: 'b', extra: n } }
export function c_two_shapes$(): string { return mk$(0).id + mk$(2).id }`,
  `function mk$(n: number) { if (n > 1) { return { id: 'a', v: 1 } } return { id: 'b', v: 'x' } }
export function c_two_types$(): string { return mk$(0).id + mk$(2).id }`,
  // A literal matches a declared struct by names only where its values fit.
  `export interface A$ { id: string; n: number }
export interface B$ { id: string; n: string }
function mk$(v: string) { return { id: v, n: 'y' } }
export function c_struct_types$(): string { return mk$('a').n }`,
  `export interface Row$ { id: number; label?: string }
function mk$(v: string) { return { id: v } }
export function c_subset_types$(): string { return mk$('a').id }`,
  `export interface Row$ { id: number; label?: string }
function mk$(v: number) { return { id: v } }
export function c_subset_fits$(): string { return String(mk$(4).id) }`,
  `export interface Id$ { id: number }
function idOf$(n: number): Id$ { return { id: n } }
function label$(s: string) { const o$ = { id: s }; return o$.id + '!' }
export function c_local_types$(): string { return label$('x') + String(idOf$(2).id) }`,
  // A nil local's writes.
  `function h$(n: number) { let u$ = undefined; if (n > 1) u$ = 'x'; return u$ ?? 'none' }
export function c_nil_one$(): string { return h$(0) + ',' + h$(2) }`,
  `function h$(n: number) { let u$ = undefined; u$ = 1; if (n > 1) u$ = 'x'; return String(u$) }
export function c_nil_mixed$(): string { return h$(0) + ',' + h$(2) }`,
  `function h$(n: number) { let u$ = undefined; u$ = 1; if (n > 1) u$ = 1.5; return String(u$) }
export function c_nil_widened$(): string { return h$(0) + ',' + h$(2) }`,
  `function h$(n: number) { let u$ = undefined; if (n > 1) u$ = n / 2; else u$ = n; return String(u$) }
export function c_nil_branches$(): string { return h$(1) + ',' + h$(3) }`,
  `function h$(n: number) { let u$ = undefined; const f$ = () => { u$ = 'cb' }; if (n > 1) f$(); return u$ ?? 'none' }
export function c_nil_callback$(): string { return h$(0) + ',' + h$(2) }`,
  // A local written through a property.
  `export interface Box$ { n: number }
function mkB$(): Box$ { return { n: 1 } }
function w$(x: number) { const o$ = mkB$(); o$.n = x; return String(o$.n) }
export function c_call_written$(): string { return w$(3) }`,
  `function al$(x: number) { const o$ = { n: 0 }; const p$ = o$; o$.n = x; return String(p$.n) }
export function c_alias$(): string { return al$(5) }`,
  `function al$(x: number) { const o$ = { n: 0 }; const xs$ = [o$]; o$.n = x; return String(xs$[0].n) }
export function c_alias_element$(): string { return al$(5) }`,
  `function cl$(x: number) { const o$ = { n: 0 }; const inc$ = () => { o$.n = o$.n + x }; inc$(); inc$(); return String(o$.n) }
export function c_closure_write$(): string { return cl$(2) }`,
  `function f$(x: number) { const o$ = { a: { b: 1 } }; o$.a.b = x; return String(o$.a.b) }
export function c_nested_write$(): string { return f$(5) }`,
  `export interface Bag$ { items: number[] }
function mkBag$(): Bag$ { return { items: [1] } }
function grow$(x: number) { const o$ = { items: [1] }; o$.items.push(x); const b$ = mkBag$(); if (x > 0) b$.items.push(x, x); return String(o$.items.length) + ',' + String(b$.items.length) }
export function c_field_push$(): string { return grow$(5) }`,
  // An enum field's `??` fallback outside the union, as for a parameter.
  `type Mode$ = 'a' | 'b'
function g$(x: Mode$ | null) { const o$ = { m: 'a' as Mode$ | null }; o$.m = x; return o$.m ?? 'none' }
export function c_enum_field$(): string { return g$(null) + ',' + g$('b') }`,
]

const CORPUS_CASES = CASES.map((c, i) => c.replaceAll('$', String(i)))

/** The identifiers a case declares (`h3`, `o3`, `Row3`, …): a warning naming one excuses it. */
function ownNames(src: string): string[] {
  return [...src.matchAll(/\b(?:function|const|let|interface|type)\s+([A-Za-z_]\w*)/g)].map((m) => m[1]!)
}

function corpus(target: 'swift' | 'kotlin'): string {
  return CORPUS_CASES.filter((src) => {
    const own = ownNames(src).filter((n) => !n.startsWith('c_'))
    return !emitCorpus(src, target).warnings.some((w) => own.some((n) => new RegExp(`\\b${n}\\b`).test(w)))
  }).join('\n')
}

describe('the review inputs: the web result, or a warning naming the case', () => {
  it.runIf(canRunSwift())('Swift', () => {
    const src = corpus('swift')
    expect(mismatches(caseNames(src), runWeb(src), runSwift(src))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlinLite())('Kotlin', () => {
    const src = corpus('kotlin')
    expect(mismatches(caseNames(src), runWeb(src), runKotlinLite(src))).toEqual([])
  }, 600_000)

  it('a function producing views in any form is not a value helper, and says so', () => {
    const src = `import { signal } from '@pyreon/reactivity'
const flag = signal(true)
function viaLocal() { const v = <Text>local</Text>; return v }
function arrJsx() { return [<Text>a</Text>, <Text>b</Text>] }
function mapJsx() { return ['a', 'b'].map((s) => <Text>{s}</Text>) }
function rows(xs: string[]) { return xs.map((s) => <Text>{s}</Text>) }
function callsJsxHelper() { return viaLocal() }
export function App() {
  return <Stack>{viaLocal()}{arrJsx()}{mapJsx()}{rows(['a'])}{callsJsxHelper()}</Stack>
}`
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(src, { target })
      for (const name of ['viaLocal', 'arrJsx', 'mapJsx', 'rows', 'callsJsxHelper']) {
        expect(r.warnings.some((w) => w.startsWith(`\`${name}\` produces views without returning one element`)), `${target} ${name}`).toBe(true)
        expect(r.warnings.some((w) => w.startsWith(`\`${name}(…)\` calls a JSX-returning helper as a FUNCTION`)), `${target} ${name} call`).toBe(true)
      }
      // Never a value helper rendered as text.
      expect(r.code).not.toMatch(/func mapJsx\(\)|fun mapJsx\(\): List/)
    }
  })

  it('a guard falling through allows, and one returning a helper\'s path is a compile error', () => {
    const src = `import { createRouter, RouterProvider, RouterView } from '@pyreon/router'
import { signal } from '@pyreon/reactivity'
const visits = signal(0)
function pathFor() { return '/login' }
function g2() { if (visits() > 3) return false }
function g3() { return pathFor() }
function g7(to: { path: string }) { if (to.path === '/x') return false }
function g8(to: { path: string }) { return pathFor() }
function Home() { return <Text>Home</Text> }
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: Home }], beforeEach: [g2, g7] })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}`
    for (const target of ['swift', 'kotlin'] as const) {
      const r = transform(src, { target })
      for (const g of ['g3', 'g8']) {
        expect(() => transform(src.replace('[g2, g7]', `[g2, ${g}]`), { target }), `${target} ${g}`).toThrow(
          `guard \`${g}\` can return something other than true / false`,
        )
      }
      expect(r.warnings.filter((w) => /guard `g[27]`/.test(w))).toEqual([])
      if (target === 'swift') {
        expect(r.code).toMatch(/func g2\(\) -> Bool \{[\s\S]*?return false[\s\S]*?return true/)
        expect(r.code).toContain('func g3() -> String')
        expect(r.code).not.toContain('append({ _ in g3() })')
      } else {
        expect(r.code).toMatch(/fun g2\(\): Boolean \{[\s\S]*?return false[\s\S]*?return true/)
        expect(r.code).toContain('fun g3(): String')
      }
    }
  })

  it('a computed builds a literal return as the struct the other returns name, and warns when they share no type', () => {
    const body = (fallback: string): string => `import { signal, computed } from '@pyreon/reactivity'
export function Screen() {
  const raw = signal('{"ok":true}')
  const p = computed(() => { try { return JSON.parse(raw()) as { ok: boolean } } catch { return ${fallback} } })
  return <Stack><Text>{p().ok ? 'y' : 'n'}</Text></Stack>
}`
    for (const target of ['swift', 'kotlin'] as const) {
      const fits = transform(body('{ ok: false }'), { target })
      expect(fits.warnings.filter((w) => w.includes('The computed `p`'))).toEqual([])
      const clash = transform(body("{ ok: 'no' }"), { target })
      expect(clash.warnings.some((w) => w.startsWith('The computed `p` returns values of different types')), target).toBe(true)
    }
  })
})
