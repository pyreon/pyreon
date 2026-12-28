// A helper whose every return is `null` / `undefined` (#5152, #5253 review round 4). Natively it returns an optional of
// no value (Swift `Never?`, Kotlin `Nothing?`) typed with the nils its returns can give, and every read of its result
// lowers:
//
// - reads that do not ask WHICH nil (`??`, `== null`, truthiness, `!`, an optional parameter, a `join` element, a JSX
//   child) for any such helper;
// - reads that ask (its text, `=== null` / `=== undefined`, `typeof`) from the static kind when there is one;
// - and for a helper that can return both, such a read is a compile error naming the helper and the read (#5310).
//
// Every corpus runs as JavaScript, on swiftc and on the Kotlin JVM, and must agree. Also here: Kotlin `<Heading>` text
// through the one text builder `<Text>` uses (M2), a container ternary with a branch that is not a view (M3), a
// fractional search start (M4), and a helper named like a SwiftUI `View` member (`body`, defaulted parameters).

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  sdkInterfaces,
  viewMemberNames,
} from '../../scripts/gen-swiftui-view-members'
import { SWIFTUI_VIEW_MEMBERS } from '../swiftui-view-members'
import {
  canRunKotlinLite,
  canRunSwift,
  caseNames,
  emitCorpus,
  mismatches,
  runKotlinLite,
  runKotlinProgram,
  runSwift,
  runSwiftProgram,
  runWeb,
} from './differential-harness'
import { transform, validateKotlin } from './first-party-plugins'
import { isKotlincAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'

/** Runs `src` on the web and on both native targets; every case must agree. */
function agreeOnBothTargets(src: string): void {
  const names = caseNames(src)
  const web = runWeb(src)
  for (const target of ['swift', 'kotlin'] as const) {
    expect(emitCorpus(src, target).warnings, target).toEqual([])
  }
  if (canRunSwift()) expect(mismatches(names, web, runSwift(src)), 'swift').toEqual([])
  if (canRunKotlinLite()) expect(mismatches(names, web, runKotlinLite(src)), 'kotlin').toEqual([])
}

// `u` returns only `undefined` (a bare `return` is one), `nl` only `null`, `maybe` either.
const HELPERS = `let calls = 0
function u(n: number) { calls = calls + n; if (n > 5) { return undefined } return }
function nl(n: number) { calls = calls + n; return null }
function maybe(n: number) { calls = calls + n; if (n > 5) { return null } return undefined }
function opt(v?: string | null): string { return v ?? 'dflt' }
`

describe('a nil-only helper: every read lowers (#5253)', () => {
  const SINGLE_KIND = `${HELPERS}
export function c_tpl(): string { return \`a\${u(1)}b\${nl(1)}c\` }
export function c_string(): string { return String(u(1)) + String(nl(1)) }
export function c_plus(): string { return 'x' + u(1) + 'y' + nl(2) }
export function c_strictU(): string { return String(u(1) === undefined) + String(u(1) === null) + String(u(1) !== undefined) + String(u(1) !== null) }
export function c_strictN(): string { return String(nl(1) === undefined) + String(nl(1) === null) + String(nl(1) !== undefined) + String(nl(1) !== null) }
export function c_typeof(): string { return typeof u(1) + ',' + typeof nl(1) }
export function c_local(): string { const v = u(1); return \`\${v}\` + String(v === undefined) }
export function c_returned(): string { return String(g()) }
function g() { return u(1) }
export function c_tern(): string { const on = calls > -1; return \`A\${on ? u(1) : 'z'}B\${!on ? 'y' : nl(1)}\` + String(on ? u(1) : 'w') }
export function c_calls(): string { calls = 0; u(1); nl(2); const a = \`\${u(3)}\`; const b = nl(4) === null; const t = typeof u(5); return String(calls) + a + String(b) + t }
`
  // Reads that do not ask which nil: every helper, `maybe` included.
  const ANY_KIND = `${HELPERS}
export function c_loose(): string { return String(maybe(1) == null) + String(u(1) != null) + String(nl(1) == undefined) }
export function c_nullish(): string { const a = maybe(1) ?? 'A'; return a + (u(1) ?? 'B') + (nl(1) ?? 'C') }
export function c_truthy(): string { return (maybe(1) ? 'T' : 'F') + (!u(1) ? 'T' : 'F') + (!!nl(1) ? 'T' : 'F') }
export function c_param(): string { return opt(maybe(1)) + opt(u(1)) + opt(nl(1)) }
export function c_join(): string { return [maybe(1), 'x', u(1), nl(1)].join('-') + '|' + [u(1)].join() }
export function c_ret(): string { return opt(wrap(1)) }
function wrap(n: number): string | undefined { return u(n) }
export function c_calls(): string { calls = 0; maybe(1); const k = maybe(2) ?? 'k'; const t = maybe(4) == null; return String(calls) + k + String(t) }
`
  it.runIf(canRunSwift() || canRunKotlinLite())(
    'the static kind answers which nil (text, strict comparison, typeof)',
    () => {
      agreeOnBothTargets(SINGLE_KIND)
    },
    300_000,
  )
  it.runIf(canRunSwift() || canRunKotlinLite())(
    'reads that do not ask which nil lower for every helper, both kinds included',
    () => {
      agreeOnBothTargets(ANY_KIND)
    },
    300_000,
  )
  it('a helper that returns only nils is typed Never? / Nothing?, and Swift may discard its result', () => {
    expect(emitCorpus(SINGLE_KIND, 'swift').code).toContain(
      '@discardableResult func u(_ n: Int) -> Never? {',
    )
    expect(emitCorpus(SINGLE_KIND, 'kotlin').code).toContain('fun u(n: Long): Nothing? {')
  })
  it('Kotlin tests an always-absent value through pyreonIsAbsent, which kotlinc cannot fold into an "always true" warning', () => {
    const code = emitCorpus(ANY_KIND, 'kotlin').code
    expect(code).toContain('pyreonIsAbsent(maybe(1L))')
    expect(code).not.toMatch(/(maybe|u|nl)\(\d+L\) [!=]= null/)
  })
})

describe('a read that asks which nil, of a helper that returns both, is a compile error naming both (#5310)', () => {
  const READS: readonly (readonly [string, string, string])[] = [
    ['a template', 'export function c_r(): string { return `x${maybe(2)}` }', 'text'],
    ['String(…)', 'export function c_r(): string { return String(maybe(2)) }', 'text'],
    ['a concatenation', "export function c_r(): string { return 'x' + maybe(2) }", 'text'],
    [
      'a local read as text',
      'export function c_r(): string { const v = maybe(2); return `${v}` }',
      'text',
    ],
    [
      'an element read as text',
      'export function c_r(): string { const r = [1, 2].map((x) => maybe(x)); return String(r[0]) }',
      'text',
    ],
    [
      '=== null',
      'export function c_r(): string { return String(maybe(2) === null) }',
      '`===` compares',
    ],
    [
      '!== undefined',
      'export function c_r(): string { return String(maybe(2) !== undefined) }',
      '`!==` compares',
    ],
    ['typeof', 'export function c_r(): string { return typeof maybe(2) }', '`typeof`'],
    ['console.log', "export function c_r(): string { console.log(maybe(2)); return 'ok' }", 'text'],
  ]
  for (const [where, src, read] of READS) {
    it(`refuses ${where}`, () => {
      for (const target of ['swift', 'kotlin'] as const) {
        expect(() => transform(`${HELPERS}\n${src}`, { target }), target).toThrow(
          /the result of `maybe`, which returns both `null` and `undefined`/,
        )
        expect(() => transform(`${HELPERS}\n${src}`, { target }), target).toThrow(
          read.endsWith('compares') ? read : `is read as ${read}`,
        )
      }
    })
  }
})

describe('typeof lowers from the static type', () => {
  const TYPEOF = `function pick(n: number): string | undefined { return n > 1 ? 'a' : undefined }
function pickN(n: number): number | null { return n > 1 ? 2 : null }
export function c_plain(): string { const s = 'x'; const n = 1.5; const b = true; const xs = [1]; return [typeof s, typeof n, typeof b, typeof xs].join(',') }
export function c_optional(): string { const a = pick(1); const b = pick(2); const c = pickN(1); const d = pickN(2); return [typeof a, typeof b, typeof c, typeof d].join(',') }
`
  it.runIf(canRunSwift() || canRunKotlinLite())(
    'as the web gives it, present or absent',
    () => {
      agreeOnBothTargets(TYPEOF)
    },
    300_000,
  )
})

describe('a nil-only helper in a view (#5253)', () => {
  const VIEW = `import { Stack, Text, Heading, Show } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
export function maybe(n: number) { if (n > 1) return null; return undefined }
export function u(n: number) { if (n > 1) return undefined; return }
export function App() {
  const on = signal(true)
  const xs = signal([1, 2])
  return <Stack>
    <Text>{maybe(2)}</Text><Text>a{u(2)}b</Text>
    <Heading>{maybe(2)}</Heading><Heading level={2}>h{u(1)}</Heading><Heading>{xs().length / 4}</Heading><Heading>{xs().length / 1}</Heading>
    {on() ? maybe(1) : <Text>b</Text>}{on() && maybe(1)}{on() ? maybe(1) : maybe(2)}
    {on() ? maybe(1) : 'x'}{on() ? (on() ? u(1) : 'y') : 'z'}
    {xs().map((x) => maybe(x))}
    <Show when={() => maybe(1)}><Text>shown</Text></Show>
  </Stack>
}`
  // The string literal each `Text(verbatim: "…")` / `Text(text = "…", …)` line passes.
  const texts = (code: string, head: string): string[] =>
    code
      .split('\n')
      .filter((l) => l.includes(head))
      .map((l) => {
        const start = l.indexOf(head) + head.length
        const ends = ['")', '", '].map((e) => l.indexOf(e, start)).filter((i) => i >= 0)
        return l.slice(start, Math.min(...ends) + 1)
      })

  it('emits with no warning on both targets', () => {
    expect(transform(VIEW, { target: 'swift' }).warnings).toEqual([])
    expect(transform(VIEW, { target: 'kotlin' }).warnings).toEqual([])
  })
  it.runIf(isSwiftUIAvailable())(
    'type-checks against the real SDK (the nested ternary branch included)',
    () => {
      const r = validateSwiftTypecheck(transform(VIEW, { target: 'swift' }).code ?? '')
      expect(r.ok, r.error).toBe(true)
    },
    180_000,
  )
  it.runIf(isKotlincAvailable())(
    'kotlinc compiles it',
    () => {
      const r = validateKotlin(transform(VIEW, { target: 'kotlin' }).code ?? '')
      expect(r.ok, r.error).toBe(true)
    },
    180_000,
  )
  it('Kotlin: a container ternary with a branch that is not a view gives each branch its own child (M3)', () => {
    const code = transform(VIEW, { target: 'kotlin' }).code
    // It was `if (on) maybe(1L) else "x"`: the "x" a bare value in a Compose block, which shows nothing.
    expect(code).toMatch(
      /if \(on\) \{\n\s+maybe\(1L\)\n\s+\} else \{\n\s+Text\(text = "\$\{"x"\}"\)\n\s+\}/,
    )
    expect(code).toMatch(/if \(on\) \{\n\s+u\(1L\)\n\s+\} else \{\n\s+Text\(text = "\$\{"y"\}"\)/)
    expect(code).not.toMatch(/else "x"/)
  })
  // The text each `<Text>` / `<Heading>` gets, executed: "" for the call and a whole Double as `2`, as on the web.
  // The Kotlin Heading went through its own builder, which printed `null` and `2.0` (M2).
  it.runIf(canRunSwift())(
    "Swift: the text is the web's",
    () => {
      const swift = transform(VIEW, { target: 'swift' }).code ?? ''
      const lits = texts(swift, 'Text(verbatim: ').filter((t) => /maybe|u\(|xs/.test(t))
      expect(lits).toHaveLength(6)
      const helpers = emitCorpus(
        'export function maybe(n: number) { if (n > 1) return null; return undefined }\nexport function u(n: number) { if (n > 1) return undefined; return }',
        'swift',
      ).code
      const out = runSwiftProgram(
        `${helpers}\nlet xs = [1, 2]\n${lits.map((t) => `print("[" + ${t} + "]")`).join('\n')}`,
      )
      expect(out).toBe('[]\n[ab]\n[]\n[h]\n[0.5]\n[2]\n')
    },
    180_000,
  )
  it.runIf(canRunKotlinLite())(
    "Kotlin: the text is the web's, on the JVM, the Heading's included",
    () => {
      const kotlin = transform(VIEW, { target: 'kotlin' }).code ?? ''
      const lits = texts(kotlin, 'Text(text = ').filter((t) => /maybe|u\(|xs/.test(t))
      expect(lits).toHaveLength(6)
      const helpers = emitCorpus(
        'export function maybe(n: number) { if (n > 1) return null; return undefined }\nexport function u(n: number) { if (n > 1) return undefined; return }',
        'kotlin',
      ).code
      const out = runKotlinProgram(
        `${helpers}\nval xs = listOf(1L, 2L)\nfun main() {\n${lits.map((t) => `  println("[" + ${t} + "]")`).join('\n')}\n}`,
      )
      expect(out).toBe('[]\n[ab]\n[]\n[h]\n[0.5]\n[2]\n')
    },
    180_000,
  )
})

describe("a fractional search start is the web's ToIntegerOrInfinity of it (M4)", () => {
  const SEARCH = `export function c_div(): string { const xs = [1, 2, 1, 2, 1]; return String(xs.indexOf(1, xs.length / 2)) + ',' + String(xs.includes(2, xs.length / 2)) + ',' + String(xs.lastIndexOf(2, xs.length / 2)) }
export function c_neg(): string { const xs = [1, 2, 1, 2, 1]; const n = 5; return String(xs.indexOf(1, n / 2)) + ',' + String(xs.includes(2, n / 2)) + ',' + String(xs.lastIndexOf(1, -n / 2)) }
export function c_nan(): string { const xs = [1, 2, 1]; const z = 0; return String(xs.indexOf(1, z / z)) + ',' + String(xs.lastIndexOf(1, z / z)) + ',' + String(xs.includes(1, z / z)) }
export function c_inf(): string { const xs = [1, 2, 1]; const z = 0; return String(xs.indexOf(1, 1 / z)) + ',' + String(xs.indexOf(1, -1 / z)) + ',' + String(xs.lastIndexOf(1, 1 / z)) + ',' + String(xs.lastIndexOf(1, -1 / z)) }
export function c_frac(): string { const xs = [1.5, 2, 1.5]; return String(xs.indexOf(1.5, 0.9)) + ',' + String(xs.indexOf(1.5, -0.5)) + ',' + String(xs.lastIndexOf(1.5, 1.9)) }
export function c_int(): string { const xs = [1, 2, 1, 2, 1]; const k = 2; return String(xs.indexOf(1, k)) + ',' + String(xs.lastIndexOf(2, k)) }
export function c_str(): string { const s = 'abcab'; const z = 0; return String(s.indexOf('a', z / z)) + ',' + String(s.indexOf('b', 1 / z)) + ',' + String(s.includes('a', s.length / 2)) }
`
  it.runIf(canRunSwift() || canRunKotlinLite())(
    'NaN is 0, a fraction truncates, ±Infinity lies past either end',
    () => {
      agreeOnBothTargets(SEARCH)
    },
    300_000,
  )
})

describe('a helper named like a SwiftUI View member builds inside a component (#5253)', () => {
  // `body` is the protocol's own requirement (the generator missed the attributed `protocol View` line); `hidden()`
  // leaves a defaulted parameter out, which a `let` alias (a closure) could not take.
  const MEMBERS = `import { Stack, Text } from '@pyreon/primitives'
function body(s: string): string { return s.toUpperCase() }
function hidden(show: boolean = true): string { return show ? 'shown' : 'hidden' }
export function App() { return <Stack><Text>{body('a')}</Text><Text>{hidden()}</Text><Text>{hidden(false)}</Text></Stack> }`
  it('calls them through forwarding functions that keep the defaults', () => {
    const r = transform(MEMBERS, { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('private func __pyreonFn_body(_ s: String) -> String { body(s) }')
    expect(r.code).toContain(
      'private func __pyreonFn_hidden(_ show: Bool = true) -> String { hidden(show) }',
    )
    expect(r.code).toContain('__pyreonFn_hidden()')
    expect(r.code).not.toMatch(/private let __pyreonFn_/)
  })
  it.runIf(isSwiftUIAvailable())(
    'type-checks against the real SDK',
    () => {
      const r = validateSwiftTypecheck(transform(MEMBERS, { target: 'swift' }).code ?? '')
      expect(r.ok, r.error).toBe(true)
    },
    180_000,
  )
  it('the member list holds `body`', () => {
    expect(SWIFTUI_VIEW_MEMBERS.has('body')).toBe(true)
  })
  // The list is generated from the newest SDK; an older SDK (a CI runner's) has fewer members, and every one of them must
  // be in the list. An SDK that adds a member the list lacks fails here: regenerate it
  // (`bun packages/native/compiler/scripts/gen-swiftui-view-members.ts`).
  it.runIf(isSwiftUIAvailable())('holds every member of the installed SDK (drift)', () => {
    const names = new Set<string>()
    for (const f of sdkInterfaces()) for (const n of viewMemberNames(readFileSync(f, 'utf8'))) names.add(n)
    expect(names.size).toBeGreaterThan(300)
    expect([...names].filter((n) => !SWIFTUI_VIEW_MEMBERS.has(n))).toEqual([])
  })
  // A module constant named like a member is captured by it inside the component, as a helper is.
  const CONSTS = `import { Stack, Text } from '@pyreon/primitives'
const padding = 8
const tag = 't'
const opacity = 0.5
export function App() { return <Stack><Text>{\`\${padding}-\${tag}-\${opacity}\`}</Text></Stack> }`
  it('reads a module constant named like a member through its file-scope alias', () => {
    const r = transform(CONSTS, { target: 'swift' })
    expect(r.warnings).toEqual([])
    for (const n of ['padding', 'tag', 'opacity']) expect(r.code).toContain(`private let __pyreonFn_${n} = ${n}`)
  })
  it.runIf(isSwiftUIAvailable())(
    'a module constant named like a member type-checks against the real SDK',
    () => {
      const r = validateSwiftTypecheck(transform(CONSTS, { target: 'swift' }).code ?? '')
      expect(r.ok, r.error).toBe(true)
    },
    180_000,
  )
  it('names a call through a function value that leaves a default out (`const f = hidden; f()`)', () => {
    const src = `import { Stack, Text } from '@pyreon/primitives'
function hidden(show: boolean = true): string { return show ? 'shown' : 'hidden' }
export function App() { const f = hidden; return <Stack><Text>{f()}</Text><Text>{f(false)}</Text></Stack> }`
    for (const target of ['swift', 'kotlin'] as const) {
      expect(() => transform(src, { target })).toThrow(/`f\(…\)` calls `hidden` through a function value with 0 of its 1 arguments/)
    }
    // Every argument given: the function value builds on both targets.
    const full = src.replace('{f()}', '{f(true)}')
    expect(() => transform(full, { target: 'swift' })).not.toThrow()
  })
})
