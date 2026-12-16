// #5161: a call of a function VALUE (a parameter, a destructured parameter, a callback parameter, a loop variable, an
// optional callback, a function returned by a call) keeps its `()`; only a signal or a computed read drops it. Each cell
// runs as JavaScript and through PMTC with the real swiftc / kotlinc, in one program per target, and must give the
// web's result without a warning.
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
  // A call of a function value is not a re-readable read: the web calls it each time, so a narrowing must not bind it
  // once (the counters show how often it ran). A re-read in the narrowed branch is named by the existing
  // unnarrowable-subject warning, and still lowered as the web runs it.
  cell('c_call_narrow_and', "let n5161a = 0\nfunction x5161a(): string | undefined { n5161a += 1; return n5161a === 1 ? 'a' : 'bbb' }\nfunction p5161x(next: () => string | undefined): boolean { return next() !== undefined && next()!.length > 1 }\nexport function CASE(): string { n5161a = 0; return String(p5161x(x5161a)) + String(n5161a) }"),
  cell('c_call_narrow_if', "let n5161b = 0\nfunction x5161b(): string | undefined { n5161b += 1; return n5161b === 1 ? 'a' : undefined }\nfunction p5161y(next: () => string | undefined): string { if (next()) { return next() ?? 'gone' } return 'none' }\nexport function CASE(): string { n5161b = 0; return p5161y(x5161b) + String(n5161b) }", {
    warnedOn: ['swift', 'kotlin'],
    warned: '`next()` is tested for presence and then read again',
  }),
  cell('c_call_narrow_ternary', "let n5161c = 0\nfunction x5161c(): string | undefined { n5161c += 1; return n5161c === 1 ? 'a' : undefined }\nfunction p5161z(next: () => string | undefined): string { return next() !== undefined ? (next() ?? 'gone') : 'none' }\nexport function CASE(): string { n5161c = 0; return p5161z(x5161c) + String(n5161c) }", {
    warnedOn: ['swift', 'kotlin'],
    warned: '`next()` is tested for presence and then read again',
  }),
  cell('c_call_narrow_guard', "let n5161d = 0\nfunction x5161d(): string | undefined { n5161d += 1; return n5161d === 1 ? 'abc' : 'x' }\nfunction p5161gd(next: () => string | undefined): number { if (next() === undefined) return -1; return next()!.length }\nexport function CASE(): string { n5161d = 0; return String(p5161gd(x5161d)) + String(n5161d) }"),
]

const ALL = CALLS
const sourceOf = (cells: readonly Cell[]): string => cells.map((c) => c.source).join('\n')

/** Each cell compiled on its own (with the helpers it calls), so a warning is the cell's own. */
function warningsOf(c: Cell, target: Target): string[] {
  const helpers = c.name === 'c_call_passed_on' ? CALLS.find((x) => x.name === 'c_call_plus')!.source + '\n' : ''

  return emitCorpus(helpers + c.source, target).warnings
}

describe('calls of function values: the web result, without a warning except the ones named', () => {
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
      // A warned cell here is still lowered (the warning names a re-read the emit performs as the web does).
      const src = sourceOf(ALL)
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

