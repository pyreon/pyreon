// Two shapes that compiled to a silent wrong value or a native build failure with no warning, each crossed with the
// variants of its class. Every cell runs as JavaScript and through PMTC with the real swiftc / kotlinc, in one program
// per target, and must give the web's result, without a warning. The cells a target does not lower are listed with
// the warning that names them, and must be warned.
//
//   #5160  an in-place array method changes the array, as a statement and as a value (`reverse`, `sort`, `fill`,
//   #5150  `push` / `unshift` giving the new length, `pop` / `shift` the removed element), on a local the function
//          declares; any other receiver (a parameter, a callback or loop variable, a prop, a component or module
//          constant) keeps the copying form, named where it differs from the web.
//   #5078  an optional narrowed by the left side of `&&` / `||` (or of a ternary's `&&` condition) is unwrapped in the
//          right side, unless a call between the test and the read may change it; the fallback after the `??` / `?:`
//          the compiler builds keeps the web's grouping.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateSwiftWithStubs } from './first-party-plugins'

type Target = 'swift' | 'kotlin'

interface Cell {
  readonly name: string
  readonly source: string
  /** Targets on which the cell is warned (by a warning containing `warned`) instead of lowered. */
  readonly warnedOn?: readonly Target[]
  readonly warned?: string
}

const cell = (name: string, body: string, extra?: Pick<Cell, 'warnedOn' | 'warned'>): Cell => ({
  name,
  source: body.replace(/CASE/g, name),
  ...extra,
})

const IN_PLACE: readonly Cell[] = [
  // Statements (#5160).
  cell('c_ip_reverse', "export function CASE(): string { const xs = [1, 2, 3]; xs.reverse(); return xs.join(',') }"),
  cell('c_ip_reverse_field', "interface B5160 { items: number[] }\nfunction q5160a(n: number): string { const o: B5160 = { items: [1, 2, n] }; o.items.reverse(); return o.items.join(',') }\nexport function CASE(): string { return q5160a(9) }"),
  cell('c_ip_reverse_strings', "function q5160b(a: string) { const ys = [a, 'b', 'c']; ys.reverse(); return ys[0] + String(ys.length) }\nexport function CASE(): string { return q5160b('a') }"),
  cell('c_ip_reverse_in_if', "export function CASE(): string { const xs = [1, 2, 3]; if (xs.length > 1) xs.reverse(); return xs.join(',') }"),
  cell('c_ip_reverse_reassigned', "export function CASE(): string { let xs = [1, 2, 3]; xs.reverse(); xs = xs.concat([0]); xs.push(5); return xs.join(',') }"),
  cell('c_ip_sort', "export function CASE(): string { const xs = [3, 1, 2]; xs.sort((a, b) => a - b); return xs.join(',') }"),
  cell('c_ip_fill', "export function CASE(): string { const xs = [1, 2, 3]; xs.fill(0); return xs.join(',') }"),
  cell('c_ip_shift', "export function CASE(): string { const xs = [1, 2, 3]; xs.shift(); return xs.join(',') }"),
  cell('c_ip_unshift', "export function CASE(): string { const xs = [1, 2, 3]; xs.unshift(0); xs.unshift(-2, -1); return xs.join(',') }"),
  cell('c_ip_pop', "export function CASE(): string { const xs = [1, 2, 3]; xs.pop(); return xs.join(',') }"),
  cell('c_ip_field_mix', "interface B5160c { items: number[] }\nexport function CASE(): string { const o: B5160c = { items: [1, 2, 3] }; o.items.unshift(0); o.items.pop(); o.items.shift(); o.items.sort((a, b) => b - a); return o.items.join(',') }"),
  cell('c_ip_foreach_push', "export function CASE(): string { const xs = [1, 2]; const out: number[] = []; xs.forEach((v) => out.push(v * 2)); return out.join(',') }"),
  cell('c_ip_copy_untouched', "export function CASE(): string { const xs = [1, 2, 3]; const ys = [...xs].reverse(); return ys.join(',') + '|' + xs.join(',') }"),
  cell('c_ip_split_reverse', "export function CASE(): string { return 'abc'.split('').reverse().join('') }"),
  // Values (#5150, and the receiver-valued methods).
  cell('c_ip_push_value', 'function q5150a(x: number) { const xs = [1]; const n = xs.push(x); return String(n) }\nexport function CASE(): string { return q5150a(4) }'),
  cell('c_ip_push_in_expression', 'function q5150b(x: number) { const xs = [1, 2]; return String(xs.push(x) + 10) + String(xs.length) }\nexport function CASE(): string { return q5150b(4) }'),
  cell('c_ip_push_many_value', 'export function CASE(): string { const xs: number[] = []; return String(xs.push(1, 2, 3)) }'),
  cell('c_ip_push_ternary', 'function q5150c(b: boolean) { const xs = [1]; const n = b ? xs.push(2) : 0; return String(n) + String(xs.length) }\nexport function CASE(): string { return q5150c(true) + q5150c(false) }'),
  cell('c_ip_push_field_value', 'interface B5150 { items: number[] }\nexport function CASE(): string { const o: B5150 = { items: [1] }; const n = o.items.push(5); return String(n) + String(o.items.length) }'),
  cell('c_ip_push_callback_value', "export function CASE(): string { const xs = [1, 2]; const lens = [5, 6].map((v) => xs.push(v)); return lens.join(',') + '|' + xs.join(',') }"),
  cell('c_ip_unshift_value', "export function CASE(): string { const xs = [1]; return String(xs.unshift(0)) + xs.join(',') }"),
  cell('c_ip_pop_value', "export function CASE(): string { const xs = [1, 2, 3]; const p = xs.pop(); return String(p) + xs.join(',') }"),
  cell('c_ip_shift_value', "export function CASE(): string { const xs = [1, 2, 3]; const f = xs.shift(); return String(f) + xs.join(',') }"),
  cell('c_ip_pop_shift_empty', 'export function CASE(): string { const xs: number[] = []; return String(xs.pop() ?? -1) + String(xs.shift() ?? -2) }'),
  cell('c_ip_reverse_value', "export function CASE(): string { const xs = [1, 2, 3]; return xs.reverse().join(',') + '|' + xs.join(',') }"),
  cell('c_ip_sort_value', "export function CASE(): string { const xs = [3, 1, 2]; return xs.sort((a, b) => a - b).join(',') + '|' + xs.join(',') }"),
  cell('c_ip_fill_value', "export function CASE(): string { const xs = [1, 2, 3]; const ys = xs.fill(7); return ys.join(',') + xs.join(',') }"),
  // Whatever the element type is inferred to be (an array of object literals, #5160 review).
  cell('c_ip_sort_objects', "export function CASE(): string { const rows = [{ name: 'b', age: 2 }, { name: 'a', age: 1 }]; rows.sort((a, b) => a.name.localeCompare(b.name)); return rows.map((r) => r.name).join(',') }"),
  cell('c_ip_sort_objects_stable', "export function CASE(): string { const xs = [{ k: 1, n: 'a' }, { k: 0, n: 'b' }, { k: 1, n: 'c' }, { k: 0, n: 'd' }]; xs.sort((a, b) => a.k - b.k); return xs.map((x) => x.n).join('') }"),
  cell('c_ip_queue', "export function CASE(): string { const q = [1]; const seen: number[] = []; while (q.length > 0) { const n = q.shift()!; seen.push(n); if (n < 4) { q.push(n * 2); q.push(n * 2 + 1) } } return seen.join(',') }"),
  cell('c_ip_stack', 'export function CASE(): string { const stack = [1, 2, 3]; let s = 0; while (stack.length > 0) { s += stack.pop() ?? 0 } return String(s) }'),
  cell('c_ip_sort_index', "export function CASE(): string { const xs = [3, 1, 2]; const top = xs.sort((a, b) => b - a)[0]; return String(top) + xs.join(',') }"),
  cell('c_ip_in_closure', "export function CASE(): string { const xs = [1, 2, 3]; const flip = () => { xs.reverse() }; flip(); return xs.join(',') }"),
  cell('c_ip_returned_local', "function q5160e(): number[] { const xs = [3, 1, 2]; return xs.sort((a, b) => a - b) }\nexport function CASE(): string { return q5160e().join(',') }"),
  // Named rather than lowered: the copying form keeps the result, not the change to the receiver.
  cell('c_ip_nested_list', "export function CASE(): string { const m = [[1, 2], [3, 4]]; m[1].reverse(); return m[1].join(',') }", {
    warnedOn: ['kotlin'],
    warned: 'does not lower in place on Kotlin',
  }),
  cell('c_ip_parameter', "function q5160d(xp: number[]): string { xp.reverse(); return xp.join(',') }\nexport function CASE(): string { return q5160d([1, 2]) }", {
    warnedOn: ['swift', 'kotlin'],
    warned: '`xp.reverse()` changes the array in place on the web, but `xp` is not rooted at a local array',
  }),
  cell('c_cp_parameter_arrow', "interface R5160 { name: string }\nconst q5160f = (rows: R5160[]) => rows.sort((a, b) => a.name.localeCompare(b.name))\nexport function CASE(): string { return q5160f([{ name: 'b' }, { name: 'a' }]).map((r) => r.name).join(',') }", {
    warnedOn: ['swift', 'kotlin'],
    warned: '`rows` is not rooted at a local array this function declares',
  }),
  cell('c_cp_parameter_reverse', "const q5160g = (xs: number[]) => xs.reverse()\nexport function CASE(): string { return q5160g([1, 2, 3]).join(',') }", {
    warnedOn: ['swift', 'kotlin'],
    warned: 'reverses a copy',
  }),
  cell('c_cp_callback_field', "interface G5160 { items: number[] }\nfunction q5160h(groups: G5160[]): string { return groups.map((g) => g.items.sort((a, b) => a - b).join('')).join(',') }\nexport function CASE(): string { return q5160h([{ items: [3, 1] }, { items: [2, 0] }]) }", {
    warnedOn: ['swift', 'kotlin'],
    warned: '`g.items.sort(…)` changes the array in place on the web',
  }),
  cell('c_cp_module_constant', "const ORDER5160 = [3, 1, 2]\nexport function CASE(): string { return ORDER5160.sort((a, b) => a - b).join(',') }", {
    warnedOn: ['swift', 'kotlin'],
    warned: '`ORDER5160` is not rooted at a local array',
  }),
  cell('c_cp_loop_variable', "export function CASE(): string { const rows = [[1, 2], [3, 4]]; for (const r of rows) r.reverse(); return rows.map((r) => r.join('')).join(',') }", {
    warnedOn: ['swift', 'kotlin'],
    warned: 'so the statement does nothing',
  }),
  cell('c_ip_alias_then_write', 'export function CASE(): string { const xa = [1, 2]; const ys = xa.reverse(); xa.push(9); return String(ys.length) }', {
    warnedOn: ['swift', 'kotlin'],
    warned: 'The write to `xa`',
  }),
  cell('c_ip_splice', "export function CASE(): string { const xs = [1, 2, 3, 4]; xs.splice(1, 2); return xs.join(',') }", {
    warnedOn: ['swift', 'kotlin'],
    warned: '`.splice()` on an array has no lowering',
  }),
]

const NARROWING: readonly Cell[] = [
  cell('c_nw_and_undefined', 'function r5078a(v: string | undefined): boolean { return v !== undefined && v.length > 0 }\nexport function CASE(): string { return String(r5078a(\'ab\')) + String(r5078a(undefined)) + String(r5078a(\'\')) }'),
  cell('c_nw_and_null', "function r5078b(v: string | null): boolean { return v != null && v.startsWith('a') }\nexport function CASE(): string { return String(r5078b('ab')) + String(r5078b(null)) + String(r5078b('b')) }"),
  cell('c_nw_if_and', "function r5078c(v: string | undefined): string { if (v !== undefined && v.length > 0) return 'y'; return 'n' }\nexport function CASE(): string { return r5078c('a') + r5078c(undefined) + r5078c('') }"),
  cell('c_nw_if_truthy', "function r5078d(v: string | undefined): string { if (v && v.length > 1) return 'y'; return 'n' }\nexport function CASE(): string { return r5078d('ab') + r5078d(undefined) + r5078d('a') + r5078d('') }"),
  cell('c_nw_or', "function r5078e(v: string | undefined): boolean { return v === undefined || v.length === 0 }\nexport function CASE(): string { return String(r5078e('ab')) + String(r5078e(undefined)) + String(r5078e('')) }"),
  cell('c_nw_or_truthy', "function r5078f(v: string | undefined): boolean { return !v || v.length === 1 }\nexport function CASE(): string { return String(r5078f('ab')) + String(r5078f(undefined)) + String(r5078f('a')) + String(r5078f('')) }"),
  cell('c_nw_chain', "function r5078g(a: string | undefined, b: string | undefined): boolean { return a !== undefined && b !== undefined && a.length > b.length }\nexport function CASE(): string { return String(r5078g('ab', 'a')) + String(r5078g(undefined, 'a')) + String(r5078g('a', undefined)) }"),
  cell('c_nw_field', "interface N5078 { name: string | undefined }\nfunction r5078h(o: N5078): boolean { return o.name !== undefined && o.name.length > 2 }\nexport function CASE(): string { return String(r5078h({ name: 'abc' })) + String(r5078h({ name: undefined })) }"),
  cell('c_nw_number', 'function r5078i(n: number | undefined): boolean { return n !== undefined && n > 2 }\nexport function CASE(): string { return String(r5078i(3)) + String(r5078i(undefined)) + String(r5078i(1)) }'),
  cell('c_nw_triple', "function r5078k(v: string | undefined): boolean { return v !== undefined && v.length > 0 && v.startsWith('a') }\nexport function CASE(): string { return String(r5078k('ab')) + String(r5078k('b')) + String(r5078k(undefined)) }"),
  cell('c_nw_ternary_condition', "function r5078l(v: string | undefined): string { return v !== undefined && v.length > 0 ? 'y' : 'n' }\nexport function CASE(): string { return r5078l('a') + r5078l(undefined) + r5078l('') }"),
  cell('c_nw_bound', "function r5078m(v: string | undefined): boolean { const ok = v != undefined && v.length < 3; return ok }\nexport function CASE(): string { return String(r5078m('ab')) + String(r5078m(undefined)) }"),
  cell('c_nw_mixed', "function r5078n(v: string | undefined, w: number | undefined): boolean { return (v != null && v.startsWith('a')) || (w !== undefined && w > 2) }\nexport function CASE(): string { return String(r5078n('ab', 1)) + String(r5078n(undefined, 3)) + String(r5078n('b', undefined)) }"),
  // A callback parameter (#5078's most common form), a ternary with two subjects, an optional-chain subject.
  // The branch an `&&` condition guards reads the value its first operand tested (m5, m7).
  cell('c_nw_if_and_body', 'function r5078y(v: number | undefined): number { let s = 0; if (v !== undefined && v > 1) s += v; return s }\nexport function CASE(): string { return String(r5078y(3)) + String(r5078y(1)) + String(r5078y(undefined)) }'),
  cell('c_nw_if_and_body_callback', 'function r5078z(xs: (number | undefined)[]): number { let s = 0; xs.forEach((v) => { if (v !== undefined && v > 1) s += v }); return s }\nexport function CASE(): string { return String(r5078z([1, undefined, 3, 0])) }'),
  cell('c_nw_if_and_body_else', "function r5078aa(a: string | undefined, b: number | undefined): string { if (a !== undefined && b !== undefined && a.length > b) return a + String(b); else return '-' }\nexport function CASE(): string { return r5078aa('abc', 1) + r5078aa('a', 3) + r5078aa(undefined, 1) + r5078aa('ab', undefined) }"),
  // The subject may change after the test (a closure assigns it, a module `let`, a write in the branch): the branch
  // reads it live, as the web does, not a snapshot bound at the test.
  cell('c_nw_live_closure_writer', "function r5078ab(v0: number | undefined): string { let v = v0; const clear = () => { v = undefined }; let s = 0; if (v !== undefined && v > 1) { clear(); s = v ?? -1 } return String(s) }\nexport function CASE(): string { return r5078ab(5) + r5078ab(1) }"),
  cell('c_nw_live_single_test', "function r5078ac(v0: number | undefined): string { let v = v0; const clear = () => { v = undefined }; let s = 0; if (v !== undefined) { clear(); s = v ?? -1 } return String(s) }\nexport function CASE(): string { return r5078ac(5) + r5078ac(undefined) }"),
  cell('c_nw_live_module_let', "let cached5078: number | undefined = undefined\nfunction reset5078(): void { cached5078 = undefined }\nfunction r5078ad(): string { let s = 'none'; if (cached5078 !== undefined && cached5078 > 1) { reset5078(); s = String(cached5078 ?? -1) } return s }\nexport function CASE(): string { cached5078 = 4; const a = r5078ad(); cached5078 = 1; return a + r5078ad() }"),
  cell('c_nw_live_captured', "function r5078ae(v0: number | undefined): string { let v = v0; const fns: (() => number | undefined)[] = []; if (v !== undefined && v > 0) { fns.push(() => v) } v = 9; return String(fns.length > 0 ? (fns[0]!() ?? -1) : -2) }\nexport function CASE(): string { return r5078ae(2) + r5078ae(undefined) }"),
  cell('c_nw_live_captured_single', "function r5078af(v0: number | undefined): string { let v = v0; const fns: (() => number | undefined)[] = []; if (v !== undefined) { fns.push(() => v) } v = 9; return String(fns.length > 0 ? (fns[0]!() ?? -1) : -2) }\nexport function CASE(): string { return r5078af(2) + r5078af(undefined) }"),
  cell('c_nw_live_assigned', "function r5078ag(v0: number | undefined): string { let v = v0; let s = 0; if (v !== undefined && v > 1) { v = v - 10; s = v } return String(s) + String(v) }\nexport function CASE(): string { return r5078ag(5) + r5078ag(1) }"),
  cell('c_nw_live_incremented', "function r5078ah(v0: number | undefined): string { let v = v0; let s = 0; if (v !== undefined && v > 1) { v++; s = v } return String(s) + String(v) }\nexport function CASE(): string { return r5078ah(5) + r5078ah(undefined) }"),
  cell('c_nw_live_loop', "function r5078ai(v0: number | undefined): string { let v = v0; const clear = () => { v = undefined }; let s = 0; if (v !== undefined) { for (let i = 0; i < 2; i++) { s += v ?? 100; clear() } } return String(s) }\nexport function CASE(): string { return r5078ai(5) }"),
  cell('c_nw_live_guard', "function r5078aj(v0: number | undefined): string { let v = v0; const clear = () => { v = undefined }; if (v === undefined) return 'none'; clear(); return String(v ?? -1) }\nexport function CASE(): string { return r5078aj(5) + r5078aj(undefined) }"),
  cell('c_nw_live_guard_module', "let last5078: number | undefined = undefined\nfunction drop5078(): void { last5078 = undefined }\nfunction r5078ak(): string { if (last5078 === undefined) return 'none'; const before = last5078 + 1; drop5078(); return String(before) + String(last5078 ?? -1) }\nexport function CASE(): string { last5078 = 4; return r5078ak() + r5078ak() }"),
  cell('c_nw_callback', "function r5078o(xs: (string | undefined)[]): number { return xs.filter((v) => v !== undefined && v.length > 1).length }\nexport function CASE(): string { return String(r5078o(['ab', undefined, 'a', 'cde'])) }"),
  cell('c_nw_ternary_two', 'function r5078p(a: number | undefined, b: number | undefined): boolean { return a !== undefined && b !== undefined ? a > b : false }\nexport function CASE(): string { return String(r5078p(2, 1)) + String(r5078p(undefined, 1)) + String(r5078p(1, undefined)) + String(r5078p(1, 2)) }'),
  // (Distinct field sets: an argument literal is built by its fields, not the parameter's type, #5198.)
  cell('c_nw_optional_chain', "interface O5078 { items: number[]; tag: string }\nfunction r5078q(o: O5078 | undefined): boolean { return o?.items !== undefined && o.items.length > 0 }\nexport function CASE(): string { return String(r5078q(undefined)) + String(r5078q({ items: [1], tag: 'a' })) + String(r5078q({ items: [], tag: 'b' })) }"),
  cell('c_nw_optional_chain_field', "interface Q5078 { items?: number[]; label: string }\nfunction r5078x(o: Q5078 | undefined): boolean { return o?.items !== undefined && o.items.length > 0 }\nexport function CASE(): string { return String(r5078x(undefined)) + String(r5078x({ label: 'a' })) + String(r5078x({ items: [1], label: 'b' })) }"),
  // A helper READING the narrowed value is no write between the test and the read.
  cell('c_nw_helper_argument', "function r5078s(v: string): string { return v + '!' }\nfunction r5078r(v: string | undefined): boolean { return v !== undefined && r5078s(v).length > 2 }\nexport function CASE(): string { return String(r5078r('ab')) + String(r5078r(undefined)) + String(r5078r('a')) }"),
  // A call the source re-evaluates and asserts (`top()!`) runs again, as on the web: nothing to narrow, nothing to name.
  cell('c_nw_asserted_reread', "interface I5078 { n: number }\nconst pool5078: I5078[] = [{ n: 3 }]\nfunction r5078v(): number { const top = (): I5078 | undefined => pool5078[0]; if (top() !== undefined) return top()!.n; return -1 }\nexport function CASE(): string { return String(r5078v()) }"),
  cell('c_nw_callback_call_condition', "interface J5078 { n: number }\nconst pool5078j: J5078[] = [{ n: 3 }]\nfunction r5078w(fs: (() => J5078 | undefined)[]): string { return fs.map((f) => (f() ? String(f()!.n) : '-')).join(',') }\nexport function CASE(): string { return r5078w([() => pool5078j[0], () => undefined]) }"),
  // A call that may change the value between the test and the read: not narrowed, named.
  cell('c_nw_stale_after_call', "interface P5078 { name: string | undefined }\nfunction r5078t(p: P5078): boolean { p.name = 'longer'; return true }\nfunction r5078u(p: P5078): boolean { return p.name !== undefined && r5078t(p) && p.name.length > 3 }\nexport function CASE(): string { return String(r5078u({ name: 'ab' })) }", {
    warnedOn: ['swift', 'kotlin'],
    warned: 'is tested for presence and then read again after `r5078t()`, which may change it',
  }),
]

// A fallback the compiler puts after its own `??` (Swift) or `?:` (Kotlin), both of which bind tighter than comparison,
// equality, `&&`, `||` and the ternary: a bare fallback with one of those took the coalesced value as its left operand.
const GROUPING: readonly Cell[] = [
  cell('c_gr_ternary_fallback', 'function g5078a(v: string | undefined, n: number): number { return v !== undefined ? v.length : n > 0 ? n : 0 }\nexport function CASE(): string { return String(g5078a(\'abc\', 7)) + String(g5078a(undefined, 7)) + String(g5078a(undefined, -1)) }'),
  cell('c_gr_two_subjects', 'function g5078b(a: number | undefined, b: number | undefined, c: number): number { return a !== undefined && b !== undefined ? a + b : a !== undefined ? a : c }\nexport function CASE(): string { return String(g5078b(1, 2, 9)) + String(g5078b(1, undefined, 9)) + String(g5078b(undefined, 2, 9)) }'),
  cell('c_gr_equality_fallback', 'function g5078c(v: string | undefined, a: boolean, b: boolean): boolean { return v !== undefined ? v.length === 2 : a === b }\nexport function CASE(): string { return String(g5078c(\'ab\', true, false)) + String(g5078c(undefined, true, false)) + String(g5078c(undefined, true, true)) }'),
  cell('c_gr_comparison_fallback', 'function g5078d(v: number | undefined, n: number): boolean { return v !== undefined ? v > 10 : n >= 3 }\nexport function CASE(): string { return String(g5078d(11, 1)) + String(g5078d(undefined, 3)) + String(g5078d(undefined, 1)) }'),
  cell('c_gr_and_fallback', 'function g5078e(v: string | undefined, a: boolean, b: boolean): boolean { return v !== undefined ? v.length > 1 : a && b }\nexport function CASE(): string { return String(g5078e(\'ab\', true, false)) + String(g5078e(undefined, true, false)) + String(g5078e(undefined, true, true)) }'),
  cell('c_gr_or_fallback', 'function g5078f(v: string | undefined, a: boolean, b: boolean): boolean { return v !== undefined ? v.length > 1 : a || b }\nexport function CASE(): string { return String(g5078f(\'a\', false, true)) + String(g5078f(undefined, false, true)) + String(g5078f(undefined, false, false)) }'),
  cell('c_gr_optional_branch', 'function g5078g(v: number | undefined, n: number, xs: number[]): number | undefined { return v !== undefined ? xs.find((x) => x > v) : n > 0 ? xs.find((x) => x > n) : undefined }\nexport function CASE(): string { return String(g5078g(1, 0, [1, 5]) ?? -1) + String(g5078g(9, 0, [1, 5]) ?? -1) + String(g5078g(undefined, 2, [1, 5]) ?? -1) + String(g5078g(undefined, 0, [1, 5]) ?? -1) }'),
  cell('c_gr_nullish_or', 'function g5078h(a: boolean | undefined, b: boolean, c: boolean): boolean { return a ?? (b || c) }\nexport function CASE(): string { return String(g5078h(false, false, true)) + String(g5078h(undefined, false, true)) + String(g5078h(true, false, false)) }'),
  cell('c_gr_nullish_equality', 'function g5078i(a: boolean | undefined, b: number, c: number): boolean { return a ?? b === c }\nexport function CASE(): string { return String(g5078i(false, 1, 1)) + String(g5078i(undefined, 1, 1)) + String(g5078i(undefined, 1, 2)) }'),
  cell('c_gr_absent_fallback', 'function g5078j(v: boolean | undefined, a: boolean, b: boolean): boolean { return v === undefined ? a || b : v }\nexport function CASE(): string { return String(g5078j(false, false, true)) + String(g5078j(undefined, false, true)) + String(g5078j(true, false, false)) }'),
]

const ALL = [...IN_PLACE, ...NARROWING, ...GROUPING]
const sourceOf = (cells: readonly Cell[]): string => cells.map((c) => c.source).join('\n')

/** Each cell compiled on its own (with the helpers it calls), so a warning is the cell's own. */
function warningsOf(c: Cell, target: Target): string[] {
  return emitCorpus(c.source, target).warnings
}

describe('in-place array methods and narrowing logical operators: the web result, or a warning naming it', () => {
  it('every cell lowers without a warning, except the ones named, which are warned', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      for (const c of ALL) {
        const ws = warningsOf(c, target)
        if (c.warnedOn?.includes(target) === true) expect(ws.some((w) => w.includes(c.warned!)), `${target} ${c.name}: ${ws.join(' | ')}`).toBe(true)
        else expect(ws, `${target} ${c.name}`).toEqual([])
      }
    }
  })

  for (const target of ['swift', 'kotlin'] as const) {
    const run = target === 'swift' ? runSwift : runKotlinLite
    const can = target === 'swift' ? canRunSwift() : canRunKotlinLite()
    it.runIf(can)(`${target}: every lowered cell gives the web result`, () => {
      const src = sourceOf(ALL.filter((c) => c.warnedOn?.includes(target) !== true))
      expect(mismatches(caseNames(src), runWeb(src), run(src))).toEqual([])
    }, 900_000)
  }
})

describe('a component constant, a module constant and a prop keep the copying form, named', () => {
  // A component body's constants are re-evaluated on every native render and bound immutably (`let` / `val`), a
  // module constant is immutable, and a prop belongs to the parent: none is a local the emitter declares writable.
  const SOURCE = `
import { Stack, Text } from '@pyreon/primitives'
const ORDER = [3, 1, 2]
export function App(props: { items: number[]; rows: number[][] }) {
  const xs = [3, 1, 2]
  return (
    <Stack>
      <Text>{xs.reverse().join(',')}</Text>
      <Text>{ORDER.sort((a, b) => a - b).join(',')}</Text>
      <Text>{props.items.reverse().join(',')}</Text>
      {props.rows.map((r) => <Text>{r.reverse().join('-')}</Text>)}
    </Stack>
  )
}`
  const COPIES = {
    swift: ['Array(xs.reversed())', 'ORDER.sorted(by: ', 'Array(items.reversed())', 'Array(r.reversed())'],
    kotlin: ['xs.reversed()', 'ORDER.sortedWith(', 'items.reversed()', 'r.reversed()'],
  }
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: each call keeps its copy and is named, with the reason that applies`, () => {
      const r = transform(SOURCE, { target })
      for (const copy of COPIES[target]) expect(r.code).toContain(copy)
      expect(r.code).not.toMatch(/\b(xs|ORDER|items|r)\.(reverse|sort)\(/)
      for (const receiver of ['xs', 'ORDER', 'r']) {
        expect(r.warnings.some((w) => w.includes(`\`${receiver}\` is not rooted at a local array this function declares`)), receiver).toBe(true)
      }
      expect(r.warnings.some((w) => w.includes('`props.items` is a prop, which the component cannot change'))).toBe(true)
    })
  }
})

describe('a signal read in a handler keeps the copying sort it always had', () => {
  const SOURCE = `
import { signal } from '@pyreon/reactivity'
import { Button, Text } from '@pyreon/primitives'
export function App() {
  const items = signal<number[]>([3, 1, 2])
  return <Button onPress={() => { items().sort((a, b) => a - b); items.set([...items()]) }}><Text>{items().join(',')}</Text></Button>
}`
  it('Swift sorts the state in place, Kotlin likewise, and both typecheck', () => {
    const swift = transform(SOURCE, { target: 'swift' })
    expect(swift.code).toContain('items.sort(by: { a, b in (a - b) < 0 })')
    const kotlin = transform(SOURCE, { target: 'kotlin' })
    expect(kotlin.code).toContain('items.sortWith(Comparator { a, b -> (a - b).compareTo(0L) })')
    const v = validateSwiftWithStubs(swift.code)
    if (!v.skipped) expect(v.error ?? '').toBe('')
  }, 300_000)
})

describe('one warning per copied call, and its own warning for a write while the array is walked', () => {
  const COPIED = [
    "export function c_one_a(): string { const rows = [[3, 1, 2], [9, 8]]; return rows.map((r) => r.reverse().join('-')).join(',') }",
    "interface G5160w { name: string; items: number[] }\nfunction q5160w(groups: G5160w[]): string { return groups.map((g) => g.items.sort((a, b) => a - b).join('')).join(',') }\nexport function c_one_b(): string { return q5160w([{ name: 'a', items: [3, 1] }]) }",
    "const ITEMS_5160w = [3, 1, 2]\nexport function c_one_c(): string { return ITEMS_5160w.reverse().join(',') }",
    "function q5160x({ items }: { items: number[] }): string { return items.reverse().join(',') }\nexport function c_one_d(): string { return q5160x({ items: [1, 2, 3] }) }",
  ]
  const WALKED = [
    "export function c_walk_a(): string { const xs = [1, 2, 3, 4]; xs.forEach(() => { xs.pop() }); return xs.join(',') }",
    "export function c_walk_b(): string { const xs = [1, 2, 3, 4]; let n = 0; for (const x of xs) { xs.pop(); n += x } return xs.join(',') + '|' + String(n) }",
    "export function c_walk_c(): string { const xs = [1, 2, 3, 4]; const out = xs.map(() => xs.shift() ?? 0); return out.join(',') + '|' + xs.join(',') }",
  ]
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: a copied reverse / sort is named once, by the copy warning`, () => {
      for (const src of COPIED) {
        const ws = emitCorpus(src, target).warnings
        expect(ws, src).toHaveLength(1)
        expect(ws[0], src).toContain('changes the array in place on the web')
      }
    })
    it(`${target}: a copy on a local alias (\`const b = a; b.reverse()\`) is named once, by the ownership pass`, () => {
      for (const src of [
        "function q5160y(a: number[]): string { const b = a; b.reverse(); return a.join(',') }\nexport function c_alias_a(): string { return q5160y([1, 2, 3]) }",
        "function q5160z(a: number[]): string { const b = a; const r = b.reverse(); return r.join(',') + '|' + a.join(',') }\nexport function c_alias_b(): string { return q5160z([1, 2, 3]) }",
      ]) {
        const ws = emitCorpus(src, target).warnings
        expect(ws, src).toHaveLength(1)
        expect(ws[0], src).toContain('The write to `b`')
      }
    })
    it(`${target}: a write to the array a loop or callback walks says so`, () => {
      for (const src of WALKED) {
        const ws = emitCorpus(src, target).warnings
        expect(ws.filter((w) => w.includes('while a loop or a callback')), src).toHaveLength(1)
        expect(ws.some((w) => w.includes('ConcurrentModificationException')), src).toBe(true)
        expect(ws.some((w) => w.includes('is not proven to reach the only copy')), src).toBe(false)
      }
    })
  }
})
