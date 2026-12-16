// Three shapes that compiled to a silent wrong value or a native build failure with no warning, each crossed with the
// variants of its class. Every cell runs as JavaScript and through PMTC with the real swiftc / kotlinc, in one program
// per target, and must give the web's result, without a warning. The cells a target cannot lower are listed with the
// warning that names them, and must be warned.
//
//   #5161  a call of a function VALUE (a parameter, a callback parameter, a loop variable, an optional callback, a
//          function returned by a call) keeps its `()`: only a signal or a computed read drops it.
//   #5160  an in-place array method changes the array, as a statement and as a value (`reverse`, `sort`, `fill`,
//   #5150  `push` / `unshift` giving the new length, `pop` / `shift` the removed element).
//   #5078  an optional narrowed by the left side of `&&` / `||` is unwrapped in the right side.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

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

const CALLS: readonly Cell[] = [
  cell('c_call_plus', 'function p5161a(f: () => number) { return f() + 1 }\nexport function CASE(): string { return String(p5161a(() => 41)) }'),
  cell('c_call_statement', 'function p5161b(cb: () => void) { cb(); cb() }\nexport function CASE(): string { let n = 0; p5161b(() => { n += 1 }); return String(n) }'),
  cell('c_call_bound', 'function p5161c(f: () => number) { const v = f(); return String(v) }\nexport function CASE(): string { return p5161c(() => 41) }'),
  cell('c_call_concat', "function p5161d(f: () => string) { return f() + '!' }\nexport function CASE(): string { return p5161d(() => 'a') }"),
  cell('c_call_with_args', 'function p5161e(f: (x: number) => number, y: number) { return f(y) * 2 - f(1) }\nexport function CASE(): string { return String(p5161e((x) => x + 1, 4)) }'),
  cell('c_call_arrow_const', 'const p5161f = (cb: () => number): number => cb() * 2\nexport function CASE(): string { return String(p5161f(() => 4)) }'),
  cell('c_call_destructured', 'function p5161g({ cb }: { cb: () => number }) { return cb() + 1 }\nexport function CASE(): string { return String(p5161g({ cb: () => 6 })) }'),
  cell('c_call_optional_narrowed', 'function p5161h(cb?: () => number) { return cb !== undefined ? cb() : -1 }\nexport function CASE(): string { return String(p5161h(() => 3)) + String(p5161h()) }'),
  cell('c_call_optional_call', 'function p5161i(cb?: () => void) { cb?.() }\nexport function CASE(): string { let n = 0; p5161i(() => { n += 1 }); p5161i(); return String(n) }'),
  cell('c_call_optional_value', 'function p5161j(cb?: () => number): string { return String(cb?.() ?? -1) }\nexport function CASE(): string { return p5161j(() => 6) + p5161j() }'),
  cell('c_call_returned', 'function p5161k(): () => number { return () => 5 }\nexport function CASE(): string { return String(p5161k()() + 1) }'),
  cell('c_call_curried_param', 'function p5161l(mk: () => () => number): string { return String(mk()()) }\nexport function CASE(): string { return p5161l(() => () => 7) }'),
  cell('c_call_captured', 'function p5161m(cb: () => number): number { const g = () => cb() + 1; return g() }\nexport function CASE(): string { return String(p5161m(() => 1)) }'),
  cell('c_call_in_callback', "function p5161n(cb: () => number) { return [1, 2].map((x) => x + cb()).join(',') }\nexport function CASE(): string { return p5161n(() => 10) }"),
  // A parameter named like a module function: the parameter is called inside, the function outside.
  cell('c_call_shadows_function', 'function t5161(): number { return 100 }\nfunction p5161o(t5161: () => number) { return t5161() + 1 }\nexport function CASE(): string { return String(p5161o(() => 1)) + String(t5161()) }'),
  cell('c_call_loop_variable', 'function p5161p(fs: (() => number)[]) { let s = 0; for (const f of fs) s += f(); return String(s) }\nexport function CASE(): string { return p5161p([() => 1, () => 2]) }'),
  cell('c_call_callback_parameter', "function p5161q(fs: (() => number)[]) { return fs.map((f) => f()).join(',') }\nexport function CASE(): string { return p5161q([() => 1, () => 2]) }"),
  cell('c_call_literal_array', "function p5161r(): string { const all = [() => 1, () => 2]; return all.map((f) => f()).join(',') }\nexport function CASE(): string { return p5161r() }"),
  cell('c_call_ternary', 'function p5161s(f: () => number, b: boolean) { return b ? f() : 0 }\nexport function CASE(): string { return String(p5161s(() => 7, true)) + String(p5161s(() => 7, false)) }'),
  cell('c_call_condition', "function p5161t(f: () => boolean) { if (f()) return 'y'; return 'n' }\nexport function CASE(): string { return p5161t(() => true) + p5161t(() => false) }"),
  cell('c_call_passed_on', 'function p5161u(f: () => number) { return p5161a(f) }\nexport function CASE(): string { return String(p5161u(() => 2)) }'),
  cell('c_call_local_alias', 'function p5161v(f: () => number) { const g: () => number = f; return g() }\nexport function CASE(): string { return String(p5161v(() => 3)) }'),
  cell('c_call_narrowed_truthy', "function p5161w(cb: (() => number) | undefined): string { if (cb) return String(cb()); return 'none' }\nexport function CASE(): string { return p5161w(() => 5) + p5161w(undefined) }"),
]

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
  // Named rather than lowered.
  cell('c_ip_nested_list', "export function CASE(): string { const m = [[1, 2], [3, 4]]; m[1].reverse(); return m[1].join(',') }", {
    warnedOn: ['kotlin'],
    warned: 'does not lower in place on Kotlin',
  }),
  cell('c_ip_parameter', "function q5160d(xp: number[]): string { xp.reverse(); return xp.join(',') }\nexport function CASE(): string { return q5160d([1, 2]) }", {
    warnedOn: ['swift', 'kotlin'],
    warned: 'The write to `xp`',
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
]

const ALL = [...CALLS, ...IN_PLACE, ...NARROWING]
const sourceOf = (cells: readonly Cell[]): string => cells.map((c) => c.source).join('\n')

/** Each cell compiled on its own (with the helpers it calls), so a warning is the cell's own. */
function warningsOf(c: Cell, target: Target): string[] {
  const helpers = c.name === 'c_call_passed_on' ? CALLS.find((x) => x.name === 'c_call_plus')!.source + '\n' : ''

  return emitCorpus(helpers + c.source, target).warnings
}

describe('function values, in-place array methods and narrowing logical operators: the web result, or a warning naming it', () => {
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

describe('a component calls its function props and parameters, and reads its signals', () => {
  // The harness runs pure logic only; a component is proven by its emit and the real toolchains' typecheck.
  const SOURCE = `
import { signal, computed } from '@pyreon/reactivity'
import { Stack, Text, Button } from '@pyreon/primitives'

interface PanelProps { onDone: () => void; label: () => string; maybe?: () => void }

export function Panel(props: PanelProps) {
  const count = signal(0)
  const doubled = computed(() => count() * 2)
  function apply(count: () => number): number { return count() + 1 }
  function bump(cb: () => void) { cb(); count.set(count() + 1) }
  function twice(cb: () => void) { const g = () => cb(); g(); g() }
  const run = (f: () => number) => f() * 2
  return (
    <Stack>
      <Button onPress={() => { props.onDone(); props.maybe?.(); bump(() => count.set(count() + 1)); twice(() => count.set(count() + 1)); count.set(apply(() => doubled()) + run(() => 1)) }}>
        <Text>{props.label()}</Text>
      </Button>
      <Text>{count()}</Text>
    </Stack>
  )
}

export function Pane({ onDone, label }: { onDone: () => void; label: () => string }) {
  const n = signal(1)
  return <Button onPress={() => { onDone(); n.set(n() + 1) }}><Text>{label()}</Text></Button>
}
`

  it('Swift: the calls keep their parentheses, the signal reads do not, and it typechecks', () => {
    const r = transform(SOURCE, { target: 'swift' })
    expect(r.warnings).toEqual([])
    // Only called: non-escaping, Swift's default. Captured by a closure: @escaping.
    expect(r.code).toContain('private func apply(_ count: () -> Int) -> Int { pyreonAdd(count(), 1) }')
    expect(r.code).toContain('private func twice(_ cb: @escaping () -> Void)')
    expect(r.code).toMatch(/private func bump\(_ cb: \(\) -> Void\) \{\s+cb\(\)\s+count = pyreonAdd\(count, 1\)/)
    expect(r.code).toContain('pyreonMul(f(), 2)')
    expect(r.code).toContain('onDone()')
    expect(r.code).toContain('maybe?()')
    expect(r.code).toContain('apply({ doubled })')
    const v = validateSwiftWithStubs(r.code)
    if (!v.skipped) expect(v.error ?? '').toBe('')
  }, 300_000)

  it('Kotlin: the calls keep their parentheses, the signal reads do not, and it typechecks', () => {
    const r = transform(SOURCE, { target: 'kotlin' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('fun apply(count: () -> Long): Long = pyreonAdd(count(), 1L)')
    expect(r.code).toMatch(/fun bump\(cb: \(\) -> Unit\) \{\s+cb\(\)\s+count = pyreonAdd\(count, 1L\)/)
    expect(r.code).toContain('pyreonMul(f(), 2L)')
    expect(r.code).toContain('maybe?.invoke()')
    expect(r.code).toContain('apply({ doubled })')
    const v = validateKotlin(r.code)
    if (!v.skipped) expect(v.error ?? '').toBe('')
  }, 300_000)
})

describe('an in-place method in a component-body constant is named, never lowered in place', () => {
  // A component body's constants are re-evaluated on every native render and bound immutably (`let` / `val`), so an
  // in-place write there would repeat per render and would not build: it keeps its copying form and is named.
  const SOURCE = `
import { Text } from '@pyreon/primitives'
export function App() {
  const xs: number[] = [1, 2, 3]
  const r = xs.reverse()
  const n = xs.push(4)
  return <Text>{String(r.length + n)}</Text>
}`
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: both calls are warned and none is lowered in place`, () => {
      const r = transform(SOURCE, { target })
      for (const [method, constName] of [['reverse', 'r'], ['push', 'n']] as const) {
        expect(r.warnings.some((w) => w.includes(`\`.${method}(…)\` on \`xs\` in the initialiser of \`${constName}\``)), method).toBe(true)
      }
      expect(r.code).not.toMatch(/xs\.reverse\(\)|xs\.append\(4\); return|xs\.add\(4L\); xs\.size/)
    })
  }
})
