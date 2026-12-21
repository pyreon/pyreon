// JavaScript truthiness in every position that coerces a value to a boolean, one rule (`truthiness.ts`): `!v`, `!!v`,
// `Boolean(v)` and the condition of an `if` or a ternary, for an optional or plain string, number (0 and NaN) and
// boolean, and an optional array. Before, each position had its own table: `!v` on an optional string or boolean
// tested presence only (#5191), `Boolean(v)` on an optional boolean too, no position saw NaN, and a plain number
// condition did not build. `Boolean(c ? a : b)` lost its grouping (#5207). Every cell runs as JavaScript, on swiftc and
// on the Kotlin JVM, and must agree.
//
// Also here, from the same 0.59 batch: `join` on a fractional array prints a whole number as JavaScript does (#5199),
// a destructured prop default that is a ternary keeps its grouping (#5208), a helper that returns a module signal's
// value is typed through it (#5151), and a camelCase function with no JSX and only nil returns is not a component
// (#5152).

import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runKotlinProgram, runSwift, runSwiftProgram, runWeb } from './differential-harness'
import { transform, validateKotlin } from './first-party-plugins'
import { isKotlincAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'

const cell = (name: string, body: string): string => body.replace(/CASE/g, name)

const TRUTHINESS: readonly string[] = [
  // `!v` / `!!v` / `Boolean(v)` as values (#5191).
  cell('c_tc_not_opt_string', "function f5191a(v: string | undefined): boolean { return !v }\nexport function CASE(): string { return String(f5191a('')) + String(f5191a('a')) + String(f5191a(undefined)) }"),
  cell('c_tc_not_opt_bool', 'function f5191b(v: boolean | undefined): boolean { return !v }\nexport function CASE(): string { return String(f5191b(false)) + String(f5191b(true)) + String(f5191b(undefined)) }'),
  cell('c_tc_not_opt_int', 'function f5191c(v: number | undefined): boolean { return !v }\nexport function CASE(): string { return String(f5191c(0)) + String(f5191c(2)) + String(f5191c(undefined)) }'),
  cell('c_tc_notnot_opt_string', "function f5191d(v: string | undefined): boolean { return !!v }\nexport function CASE(): string { return String(f5191d('')) + String(f5191d('a')) + String(f5191d(undefined)) }"),
  cell('c_tc_notnot_opt_bool', 'function f5191e(v: boolean | undefined): boolean { return !!v }\nexport function CASE(): string { return String(f5191e(false)) + String(f5191e(true)) + String(f5191e(undefined)) }'),
  cell('c_tc_bool_opt_bool', 'function f5191f(v: boolean | undefined): boolean { return Boolean(v) }\nexport function CASE(): string { return String(f5191f(false)) + String(f5191f(true)) + String(f5191f(undefined)) }'),
  cell('c_tc_bool_opt_string', "function f5191g(v: string | undefined): boolean { return Boolean(v) }\nexport function CASE(): string { return String(f5191g('')) + String(f5191g('a')) + String(f5191g(undefined)) }"),
  cell('c_tc_not_opt_array', 'function f5191h(v: number[] | undefined): boolean { return !v }\nexport function CASE(): string { return String(f5191h([])) + String(f5191h([1])) + String(f5191h(undefined)) }'),
  // NaN is falsy: a fractional number (`a / b`), plain and optional.
  cell('c_tc_not_double', 'function f5191i(a: number, b: number): boolean { const v = a / b; return !v }\nexport function CASE(): string { return String(f5191i(0, 0)) + String(f5191i(0, 1)) + String(f5191i(1, 2)) }'),
  cell('c_tc_bool_double', 'function f5191j(a: number, b: number): boolean { const v = a / b; return Boolean(v) }\nexport function CASE(): string { return String(f5191j(0, 0)) + String(f5191j(0, 1)) + String(f5191j(1, 2)) }'),
  cell('c_tc_not_opt_double', 'function f5191k(a: number, b: number, on: boolean): boolean { const v: number | undefined = on ? a / b : undefined; return !v }\nexport function CASE(): string { return String(f5191k(0, 0, true)) + String(f5191k(1, 2, true)) + String(f5191k(1, 2, false)) }'),
  // Conditions: a plain number did not build; NaN took the branch.
  cell('c_tc_if_int', "function f5191l(v: number): string { if (v) return 'y'; return 'n' }\nexport function CASE(): string { return f5191l(0) + f5191l(3) }"),
  cell('c_tc_tern_int', "function f5191m(v: number): string { return v ? 'y' : 'n' }\nexport function CASE(): string { return f5191m(0) + f5191m(-1) }"),
  cell('c_tc_if_double', "function f5191n(a: number, b: number): string { const v = a / b; if (v) return 'y'; return 'n' }\nexport function CASE(): string { return f5191n(0, 0) + f5191n(0, 1) + f5191n(1, 2) }"),
  cell('c_tc_tern_not_double', "function f5191o(a: number, b: number): string { const v = a / b; return !v ? 'falsy' : 'truthy' }\nexport function CASE(): string { return f5191o(0, 0) + f5191o(1, 2) }"),
  cell('c_tc_if_opt_double', "function f5191p(a: number, b: number, on: boolean): string { const v: number | undefined = on ? a / b : undefined; if (v) return 'y'; return 'n' }\nexport function CASE(): string { return f5191p(0, 0, true) + f5191p(1, 2, true) + f5191p(1, 2, false) }"),
  cell('c_tc_or_not_opt_bool', "function f5191q(v: boolean | undefined, w: boolean): string { if (!v || w) return 'y'; return 'n' }\nexport function CASE(): string { return f5191q(false, false) + f5191q(true, false) + f5191q(undefined, false) + f5191q(true, true) }"),
  // `Boolean(c ? a : b)` keeps the ternary's grouping (#5207).
  cell('c_tc_bool_ternary_number', 'function f5207a(c: boolean, a: number | undefined, b: number | undefined): boolean { return Boolean(c ? a : b) }\nexport function CASE(): string { return String(f5207a(true, undefined, 3)) + String(f5207a(false, 1, undefined)) + String(f5207a(true, 2, undefined)) }'),
  // A literal operand folds to its JS truth value (`!0` is true, `if ('')` never runs).
  cell('c_tc_lit_not', "export function CASE(): string { return String(!0) + String(!'') + String(!!'a') + String(!null) + String(!undefined) + String(!!NaN) + String(!-0) + String(!!``) }"),
  // A sign converts a string first (`+'0'` is 0), so it is a number's truth, not the string's.
  cell('c_tc_lit_sign_string', "export function CASE(): string { return String(!+'0') + String(!-'') + String(!+'1') + String(!!-'x') + String(!-1) }"),
  cell('c_tc_lit_bool', "export function CASE(): string { return String(Boolean(0)) + String(Boolean('x')) + String(Boolean(null)) + String(Boolean(1.5)) }"),
  // A present object or array is truthy whatever it holds (`!{}` and `![]` are false).
  cell('c_tc_obj_not', "interface O5253 { a: number }\nfunction f5253o(o: O5253, xs: number[]): string { const e: number[] = []; return String(!o) + String(!!o) + String(!xs) + String(!e) + String(o ? 'y' : 'n') }\nexport function CASE(): string { return f5253o({ a: 1 }, [1]) }"),
  cell('c_tc_lit_if', "export function CASE(): string { let s = 'a'; if ('') s += 'b'; if (0) s += 'c'; if ('x') s += 'd'; if (!0) s += 'e'; return s + (0 ? 'y' : 'n') }"),
  cell('c_tc_bool_ternary_string', "function f5207b(c: boolean, a: string | undefined, b: string | undefined): boolean { return Boolean(c ? a : b) }\nexport function CASE(): string { return String(f5207b(true, undefined, 'x')) + String(f5207b(false, 'x', '')) + String(f5207b(true, 'y', undefined)) }"),
]

const JOIN: readonly string[] = [
  // A whole number in a fractional array prints as JavaScript prints it (#5199).
  cell('c_tc_join_push', "export function CASE(): string { const xs = [0.5, 1.5]; xs.push(2); return xs.join(',') }"),
  cell('c_tc_join_default', 'export function CASE(): string { const xs = [0.5, 2, -3]; return xs.join() }'),
  cell('c_tc_join_mapped', "export function CASE(): string { return [0.5, 2].map((x) => x * 2).join('|') }"),
  // `toString()` on a fractional number is the same formatter as `String(x)`.
  cell('c_tc_tostring', "export function CASE(): string { const x = 0.5 + 1.5; return x.toString() + '|' + [0.5, 1.5].map((y) => (y * 2).toString()).join(',') }"),
  // An integer beside a fractional literal is one JS number: a fractional array on both targets (Kotlin `List<Double>`).
  // A search on a fractional array takes a Double on Kotlin: an integer argument is converted (`1.0`, `n.toDouble()`).
  cell('c_tc_search_mixed', "export function CASE(): string { const xs = [1, 2.5]; return String(xs.indexOf(1)) + String(xs.includes(1)) + String(xs.indexOf(2.5)) + String(xs.lastIndexOf(1)) }"),
  cell('c_tc_search_frac', "function q5253s(n: number): string { const ys = [0.5, 1, 1.5]; return String(ys.indexOf(n)) + String(ys.includes(n)) }\nexport function CASE(): string { return q5253s(1) + q5253s(2) }"),
  cell('c_tc_mixed_literal', "export function CASE(): string { const xs = [2, 0.5]; return String(xs[0]! + 1) + '|' + String([1, 2.5].filter((x) => x > 1).length) + '|' + xs.join(',') }"),
]

describe('JavaScript truthiness: one rule for !v, !!v, Boolean(v) and conditions (#5191, #5207)', () => {
  it('every cell lowers without a warning', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      for (const src of [...TRUTHINESS, ...JOIN]) expect(emitCorpus(src, target).warnings, `${target}: ${src}`).toEqual([])
    }
  })

  for (const target of ['swift', 'kotlin'] as const) {
    const run = target === 'swift' ? runSwift : runKotlinLite
    const can = target === 'swift' ? canRunSwift() : canRunKotlinLite()
    it.runIf(can)(`${target}: every truthiness cell gives the web result`, () => {
      const src = TRUTHINESS.join('\n')
      expect(mismatches(caseNames(src), runWeb(src), run(src))).toEqual([])
    }, 900_000)
    it.runIf(can)(`${target}: number-to-text and fractional arrays give the web result (#5199)`, () => {
      const src = JOIN.join('\n')
      expect(mismatches(caseNames(src), runWeb(src), run(src))).toEqual([])
    }, 900_000)
  }
})

const PROP_DEFAULT = `import { Text } from '@pyreon/primitives'
const COMPACT = false
const ON_BY_DEFAULT = true
export function Badge({ size = COMPACT ? 10 : 20, on = ON_BY_DEFAULT ? false : true, label = 'x' }: { size?: number; on?: boolean; label?: string }) {
  return <Text>{String(size) + String(on) + label}</Text>
}
`

describe('a destructured prop default that is a ternary keeps its grouping (#5208)', () => {
  it('the default is grouped on both targets; a literal default is unchanged', () => {
    const swift = transform(PROP_DEFAULT, { target: 'swift' })
    expect(swift.code).toMatch(/size \?\? \(COMPACT \? 10 : 20\)/)
    expect(swift.code).toMatch(/on \?\? \(ON_BY_DEFAULT \? false : true\)/)
    expect(swift.code).toMatch(/label \?\? "x"\)/)
    const kotlin = transform(PROP_DEFAULT, { target: 'kotlin' })
    expect(kotlin.code).toMatch(/size \?: \(?if \(COMPACT\) 10L else 20L/)
    expect(kotlin.code).toMatch(/on \?: \(?if \(ON_BY_DEFAULT\) false else true/)
  })
  it.runIf(isSwiftUIAvailable())('swiftc type-checks it (real SDK)', () => {
    const r = validateSwiftTypecheck(transform(PROP_DEFAULT, { target: 'swift' }).code)
    expect(r.ok, r.ok ? '' : r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(PROP_DEFAULT, { target: 'kotlin' }).code)
    expect(r.ok, r.ok ? '' : r.error).toBe(true)
  }, 180_000)
})

const MODULE_HELPER = `import { signal } from '@pyreon/reactivity'
import { Button, Stack, Text } from '@pyreon/primitives'
const count = signal(0)
function tick() { count.set(count() + 1); return count() }
export function App() {
  return <Stack><Text>{String(count())}</Text><Button onPress={() => { tick() }}>Go</Button></Stack>
}
`

describe('a helper that writes and returns a module signal is typed through it (#5151)', () => {
  it('both targets emit `tick` with an integer return and no warning', () => {
    const swift = transform(MODULE_HELPER, { target: 'swift' })
    expect(swift.warnings).toEqual([])
    expect(swift.code).toContain('func tick() -> Int {')
    const kotlin = transform(MODULE_HELPER, { target: 'kotlin' })
    expect(kotlin.warnings).toEqual([])
    expect(kotlin.code).toContain('fun tick(): Long {')
  })
  it.runIf(isSwiftUIAvailable())('swiftc type-checks it (real SDK)', () => {
    const r = validateSwiftTypecheck(transform(MODULE_HELPER, { target: 'swift' }).code)
    expect(r.ok, r.ok ? '' : r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(MODULE_HELPER, { target: 'kotlin' }).code)
    expect(r.ok, r.ok ? '' : r.error).toBe(true)
  }, 180_000)
})

describe('a camelCase function with no JSX and only nil returns is not a component (#5152)', () => {
  // Natively it is a function with no result: its call renders nothing as a JSX child (as `{undefined}` does on the
  // web), runs as a statement, and is named where its value is read, which a function with no result cannot give.
  const VALUE = 'function maybe(n: number) { if (n > 1) return null; return undefined }\nexport function c_tc_nil(): string { return String(maybe(2) ?? "none") }'
  const CHILD = `import { Stack, Text } from '@pyreon/primitives'
export function maybe(n: number) { if (n > 1) return null; return undefined }
export function App() { return <Stack>{maybe(2)}<Text>a</Text></Stack> }`
  it('it is a helper, not a component, on both targets', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const { code, warnings } = emitCorpus(VALUE, target)
      expect(code, target).toMatch(/func maybe\(_ n: Int\) \{|fun maybe\(n: Long\) \{/)
      expect(code, target).not.toMatch(/struct maybe/)
      expect(warnings.join('\n'), target).not.toContain('Component maybe')
    }
  })
  it('its value read is named', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(emitCorpus(VALUE, target).warnings.join('\n'), target).toContain('maybe returns only `null` / `undefined`')
    }
  })
  it('as a JSX child it renders nothing, with no warning, on both targets', () => {
    const swift = transform(CHILD, { target: 'swift' })
    const kotlin = transform(CHILD, { target: 'kotlin' })
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
    expect(swift.code).toContain('let _ = maybe(2)')
    expect(kotlin.code).toMatch(/^\s*maybe\(2L\)$/m)
  })
  it.runIf(isSwiftUIAvailable())('as a JSX child it type-checks against the real SDK', () => {
    const r = validateSwiftTypecheck(transform(CHILD, { target: 'swift' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  })
  it.runIf(isKotlincAvailable())('as a JSX child kotlinc compiles it', () => {
    const r = validateKotlin(transform(CHILD, { target: 'kotlin' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  })
  it('a camelCase function that renders JSX somewhere and returns null keeps the component path', () => {
    const view = "import { Text } from '@pyreon/primitives'\nexport function badge(props: { n: number }) { if (props.n > 1) return <Text>{'big'}</Text>; return null }"
    expect(transform(view, { target: 'swift' }).warnings.join('\n')).not.toContain('badge is a top-level helper')
  })
})

describe('a nil-only helper: where its value is read (#5253 review)', () => {
  const HELPER = 'export function maybe(n: number) { if (n > 1) return null; return undefined }'
  // Text children, a container child, and a ternary or `&&` branch in a container: the web renders the nil as nothing.
  const RENDERS = `import { Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
${HELPER}
export function App() {
  const on = signal(true)
  return <Stack><Text>{maybe(2)}</Text><Text>a{maybe(2)}b</Text>{on() ? maybe(1) : <Text>b</Text>}{on() && maybe(1)}{on() ? maybe(1) : maybe(2)}</Stack>
}`
  const texts = (code: string, head: string): string[] =>
    code.split('\n').filter((l) => l.includes(head)).map((l) => l.slice(l.indexOf(head) + head.length, l.lastIndexOf(')')))

  it('renders with no warning on both targets', () => {
    expect(transform(RENDERS, { target: 'swift' }).warnings).toEqual([])
    expect(transform(RENDERS, { target: 'kotlin' }).warnings).toEqual([])
  })
  it.runIf(isSwiftUIAvailable())('type-checks against the real SDK', () => {
    const r = validateSwiftTypecheck(transform(RENDERS, { target: 'swift' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it', () => {
    const r = validateKotlin(transform(RENDERS, { target: 'kotlin' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  // The text each `<Text>` gets, executed: "" for the call, as on the web (it printed `()` / `kotlin.Unit`).
  it.runIf(canRunSwift())('Swift: the text is the web\'s', () => {
    const swift = transform(RENDERS, { target: 'swift' }).code ?? ''
    const lits = texts(swift, 'Text(verbatim: ').filter((t) => t.includes('maybe'))
    expect(lits).toHaveLength(2)
    const helper = emitCorpus(HELPER, 'swift').code
    expect(runSwiftProgram(`${helper}\n${lits.map((t) => `print("[" + ${t} + "]")`).join('\n')}`)).toBe('[]\n[ab]\n')
  }, 180_000)
  it.runIf(canRunKotlinLite())('Kotlin: the text is the web\'s, on the JVM', () => {
    const kotlin = transform(RENDERS, { target: 'kotlin' }).code ?? ''
    const lits = texts(kotlin, 'Text(text = ').filter((t) => t.includes('maybe'))
    expect(lits).toHaveLength(2)
    const helper = emitCorpus(HELPER, 'kotlin').code
    expect(runKotlinProgram(`${helper}\nfun main() {\n${lits.map((t) => `  println("[" + ${t} + "]")`).join('\n')}\n}`)).toBe('[]\n[ab]\n')
  }, 180_000)

  // Every other position reads the value, which a function with no result cannot give: named, on both targets.
  const READS: readonly (readonly [string, string])[] = [
    ['a template', `export function c_r1(): string { return \`x\${maybe(2)}\` }`],
    ['a concatenation', "export function c_r2(): string { return 'x' + maybe(2) }"],
    ['an argument', 'export function c_r3(): string { return String(maybe(2)) }'],
    ['a return', 'export function wrap(n: number): string | null { return maybe(n) }'],
    ['a prop', "import { Text } from '@pyreon/primitives'\nfunction Label(props: { text?: string | null }) { return <Text>{props.text ?? 'none'}</Text> }\nexport function App() { return <Label text={maybe(2)} /> }"],
    ['a ternary inside a <Text>', "import { Text } from '@pyreon/primitives'\nimport { signal } from '@pyreon/reactivity'\nexport function App() { const on = signal(true); return <Text>{on() ? maybe(1) : 'b'}</Text> }"],
    ['an && inside a <Text>', "import { Text } from '@pyreon/primitives'\nimport { signal } from '@pyreon/reactivity'\nexport function App() { const on = signal(true); return <Text>{on() && maybe(1)}</Text> }"],
    ['a <For> render function', "import { Stack, For } from '@pyreon/primitives'\nimport { signal } from '@pyreon/reactivity'\nexport function App() { const xs = signal([1, 2]); return <Stack><For each={xs()} by={(x) => x}>{(x) => maybe(x)}</For></Stack> }"],
  ]
  for (const [where, src] of READS) {
    it(`names ${where}`, () => {
      for (const target of ['swift', 'kotlin'] as const) {
        expect(transform(`${HELPER}\n${src}`, { target }).warnings.join('\n'), target).toContain('maybe returns only `null` / `undefined`')
      }
    })
  }
})

describe('a helper named like a SwiftUI View member builds inside a component (#5253 review)', () => {
  // `hidden(false)` inside the `View` struct is the `View.hidden()` modifier; the call goes through the file-scope alias.
  const HIDDEN = `import { Stack, Text } from '@pyreon/primitives'
function hidden(show: boolean) { if (!show) return null; return null }
function padding(n: number): number { return n * 2 }
export function App() { return <Stack>{hidden(false)}<Text>{String(padding(2))}</Text></Stack> }`
  it('calls it through its alias, with no warning', () => {
    const r = transform(HIDDEN, { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('let _ = __pyreonFn_hidden(false)')
    expect(r.code).toContain('private let __pyreonFn_padding = padding')
  })
  it.runIf(isSwiftUIAvailable())('type-checks against the real SDK', () => {
    const r = validateSwiftTypecheck(transform(HIDDEN, { target: 'swift' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
  it.runIf(isKotlincAvailable())('kotlinc compiles it (a Compose component is a function: nothing to capture the name)', () => {
    const r = validateKotlin(transform(HIDDEN, { target: 'kotlin' }).code ?? '')
    expect(r.ok, r.error).toBe(true)
  }, 180_000)
})
