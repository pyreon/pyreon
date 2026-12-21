/**
 * The mirror of `plain-container-walk.test.ts`: there, every read of a plain
 * binding must be rewritten; here, a read of a SHADOWING binding must not be.
 *
 * Every container of `_containers.ts` is placed inside each way the name can
 * be bound around it, and the TypeScript checker — not an expectation written
 * here — decides which occurrences of `count` read the plain state. Both
 * backends must rewrite exactly those, byte-identically, and every output must
 * parse. A case where the number of `count` occurrences changes (a props
 * default is pasted at each read site) is listed by name, never skipped.
 *
 * Namespace / module bodies and enum initializers are not walked by Plain Mode
 * (documented), so they are not binding positions here; the no-regression
 * script (`scripts/plain-no-regression.ts`) covers them against main.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { transformPlain } from '../plain'
import { CONTAINERS, PLAIN_NOT_WALKED } from './_containers'
import {
  BINDINGS,
  EXTRA,
  FOR_WRITES,
  MODES,
  PRELUDE,
  PRELUDE_IMPORTED,
  PROP_BINDINGS,
  livenessInputs,
  PROPS_PRELUDE,
  propProblems,
  READ_SHAPES,
  resolvePropUsesMany,
  REVIEW_PROBES_3,
  resolveReadsMany,
  resolveUses,
  resolveUsesMany,
  rewrittenReads,
  useProblems,
  WRITE_SHAPES,
  WRITE_SHAPES_TS,
} from './_scope-oracle'

type NativePlain = (code: string, filename: string, known: string[] | null) => { code: string } | null

let nativePlain: NativePlain | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  nativePlain =
    (createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as { transformPlain?: NativePlain })
      .transformPlain ?? null
} catch {
  // JS-only run: the oracle still checks the JS pre-pass.
}

/**
 * Cases where the pre-pass changes the NUMBER of `count` occurrences, so the
 * occurrence-by-occurrence oracle cannot line them up — each with the reason.
 */
const COUNT_CHANGES: Record<string, string> = {}

type Outcome = { checked: number; mismatches: string[]; countChanged: string[]; invalid: string[] }

function parses(code: string): string | null {
  const { errors } = parseSync('out.tsx', code)
  return errors.length > 0 ? errors[0]!.message : null
}

/**
 * Under coverage (`PYREON_COVERAGE_RUN`, set by `scripts/check-coverage.ts`)
 * a grid runs every 8th case, in a fixed order. V8 coverage slows the
 * TypeScript checker like any other code, and the grids alone took about
 * 300 s of the package's 600 s coverage deadline on a CI runner. The sample
 * covers exactly the statements, branches and functions the full grids do
 * (measured: identical covered counts), and the full grids gate in the Test
 * job, which runs this file on every pull request. A set under 64 cases
 * always runs whole.
 */
const STRIDE = process.env.PYREON_COVERAGE_RUN === '1' ? 8 : 1

function sample<T>(cases: readonly T[]): readonly T[] {
  return STRIDE === 1 || cases.length < 64 ? cases : cases.filter((_, i) => i % STRIDE === 0)
}

/** A lower bound on the checked cases of a grid, scaled to the sample that ran. */
const atLeast = (n: number): number => Math.floor(n / STRIDE)

/** One generated case: its source, the label a failure is reported under, the file name it is parsed as. */
type Case = { src: string; label: string; file?: string }

/**
 * Every case of a test goes through the oracle together: one TypeScript
 * program for the sources and one for the outputs (`checkMany` in
 * `_scope-oracle.ts`), not two per case.
 */
function run(all: readonly Case[], out: Outcome, known: string[] | null = null): void {
  const cases = sample(all)
  const oracles = resolveReadsMany(cases.map((c) => ({ code: c.src })), 'count')
  cases.forEach(({ src, label }, i) => {
    const oracle = oracles[i]!
    if (oracle.invalid !== null) {
      out.invalid.push(`${label}: ${oracle.invalid}`)
      return
    }
    const js = transformPlain(src, 'c.tsx', known ? { knownSignals: known } : {})
    if (!js) throw new Error(`[test] not a Plain Mode module: ${label}`)
    const jsError = parses(js.code)
    if (jsError) out.mismatches.push(`${label}: JS output does not parse (${jsError})\n${js.code}`)
    if (nativePlain) {
      const rs = nativePlain(src, 'c.tsx', known)
      if (rs?.code !== js.code) {
        out.mismatches.push(`${label}: Rust ≢ JS\n--- JS\n${js.code}\n--- Rust\n${rs?.code}`)
        return
      }
    }
    const rewritten = rewrittenReads(js.code, 'count')
    if (rewritten.length !== oracle.reads.length) {
      out.countChanged.push(label)
      return
    }
    out.checked++
    if (rewritten.some((r, k) => r !== oracle.reads[k])) {
      out.mismatches.push(`${label}\n  oracle    ${JSON.stringify(oracle.reads)}\n  pre-pass  ${JSON.stringify(rewritten)}\n${js.code}`)
    }
  })
}

describe('Plain Mode pre-pass — a shadowed name is never rewritten (TypeScript checker oracle)', () => {
  for (const [mode, { prelude, known }] of Object.entries(MODES)) {
    describe(mode, () => {
      for (const [binding, wrapper] of Object.entries(BINDINGS)) {
        it(binding, { timeout: 120_000 }, () => {
          const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
          const cases: Case[] = []
          for (const [shape, read] of Object.entries(READ_SHAPES)) {
            for (const c of CONTAINERS) {
              if (c.name in PLAIN_NOT_WALKED) continue
              const src = prelude + wrapper.replace('@C@', c.src.replace('@J@', read))
              cases.push({ src, label: `${c.name} | ${binding} | ${shape}` })
            }
          }
          run(cases, out, known)
          expect(out.mismatches, out.mismatches.join('\n\n')).toEqual([])
          // A changed occurrence count is never a silent pass: each is listed with its reason.
          expect(out.countChanged.filter((l) => !(l.split(' | ')[0]! in COUNT_CHANGES))).toEqual([])
          // Most containers form a valid program in every binding position.
          expect(out.checked, JSON.stringify(out)).toBeGreaterThan(atLeast(CONTAINERS.length))
        })
      }
    })
  }

  it('whole programs: overloads, declare functions, decorators, try bodies, import-equals', () => {
    const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
    run(Object.entries(EXTRA).map(([label, src]) => ({ src, label })), out)
    expect(out.mismatches, out.mismatches.join('\n\n')).toEqual([])
    expect(out.invalid).toEqual([])
    expect(out.countChanged).toEqual([])
    expect(out.checked).toBe(Object.keys(EXTRA).length)
  })

  it('the third review: block functions under imported state, and own names', () => {
    const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
    for (const probe of REVIEW_PROBES_3) {
      const imported = probe.startsWith('KS:')
      const src = imported ? PRELUDE_IMPORTED + probe.slice(3) : PRELUDE + probe
      run([{ src, label: probe }], out, imported ? ['count'] : null)
    }
    expect(out.mismatches, out.mismatches.join('\n\n')).toEqual([])
    expect(out.invalid).toEqual([])
    expect(out.countChanged).toEqual([])
  })
})

/**
 * Writes: through every wrapper TypeScript allows on a target (`as`, `!`,
 * `satisfies`, `<T>`, parentheses), for `=`, compound and logical
 * assignment, `++` / `--`, destructuring and for-in / for-of heads. The use
 * oracle (`resolveUses`) runs on the source and on the output, so both
 * directions are checked without lining occurrences up: a write to the state
 * became a `.set` call (or, where the pre-pass does not rewrite it — imported
 * state, a for-in / for-of head — stayed exactly as written), every read of it
 * a `count()` call, and a shadowing binding's uses are exactly as written.
 *
 * The full container × binding × shape grid runs in
 * `scripts/plain-no-regression.ts`; here: every shape in every container
 * with no shadow and under a parameter, and every shape under every binding
 * in three containers.
 */
function runUses(all: readonly Case[], out: Outcome, known: string[] | null): void {
  const cases = sample(all)
  const inputs = resolveUsesMany(cases.map((c) => ({ code: c.src, file: c.file! })), 'count')
  const pending: Array<{ label: string; file: string; input: (typeof inputs)[number]; code: string }> = []
  cases.forEach(({ src, label, file }, i) => {
    const input = inputs[i]!
    if (input.invalid !== null) {
      out.invalid.push(`${label}: ${input.invalid}`)
      return
    }
    const js = transformPlain(src, file!, known ? { knownSignals: known } : {})
    if (!js) throw new Error(`[test] not a Plain Mode module: ${label}`)
    if (nativePlain) {
      const rs = nativePlain(src, file!, known)
      if (rs?.code !== js.code) {
        out.mismatches.push(`${label}: Rust ≢ JS\n--- JS\n${js.code}\n--- Rust\n${rs?.code}`)
        return
      }
    }
    pending.push({ label, file: file!, input, code: js.code })
  })
  const outputs = resolveUsesMany(pending.map(({ code, file }) => ({ code, file })), 'count')
  pending.forEach(({ label, input, code }, i) => {
    const output = outputs[i]!
    out.checked++
    const problems = output.invalid !== null ? [`output: ${output.invalid}`] : useProblems(input, output, known !== null)
    if (problems.length > 0) out.mismatches.push(`${label}: ${problems.join('; ')}\n${code}`)
  })
}

const WRITE_GRID_BINDINGS = ['no shadow (control)', 'parameter', 'body var, container in a parameter default']
const WRITE_GRID_CONTAINERS = ['expression statement', 'arrow concise body', 'class static block']

describe('Plain Mode pre-pass — a write through any wrapper is a write (TypeScript checker use oracle)', () => {
  const shapes = (): Array<[string, string, string]> => [
    ...Object.entries(WRITE_SHAPES).map(([k, v]): [string, string, string] => [k, v, 'c.tsx']),
    ...Object.entries(WRITE_SHAPES_TS).map(([k, v]): [string, string, string] => [k, v, 'c.ts']),
  ]
  for (const [mode, { prelude, known }] of Object.entries(MODES)) {
    describe(mode, () => {
      for (const binding of WRITE_GRID_BINDINGS) {
        it(`every shape in every container: ${binding}`, { timeout: 120_000 }, () => {
          const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
          const cases: Case[] = []
          for (const [shape, write, file] of shapes()) {
            for (const c of CONTAINERS) {
              if (c.name in PLAIN_NOT_WALKED) continue
              const src = prelude + BINDINGS[binding]!.replace('@C@', c.src.replace('@J@', write))
              cases.push({ src, label: `${c.name} | ${shape} | ${file}`, file })
            }
          }
          runUses(cases, out, known)
          expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
          expect(out.checked, JSON.stringify(out.invalid.slice(0, 5))).toBeGreaterThan(atLeast(CONTAINERS.length * 10))
        })
      }

      it('every shape under every binding', { timeout: 120_000 }, () => {
        const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
        const cases: Case[] = []
        for (const [binding, wrapper] of Object.entries(BINDINGS)) {
          for (const [shape, write, file] of shapes()) {
            for (const name of WRITE_GRID_CONTAINERS) {
              const c = CONTAINERS.find((x) => x.name === name)!
              const src = prelude + wrapper.replace('@C@', c.src.replace('@J@', write))
              cases.push({ src, label: `${name} | ${binding} | ${shape} | ${file}`, file })
            }
          }
        }
        runUses(cases, out, known)
        expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
        expect(out.checked).toBeGreaterThan(atLeast(Object.keys(BINDINGS).length * 40))
      })

      it('for-in / for-of heads stay as written, wrapped or not, under every binding', () => {
        const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
        const cases: Case[] = []
        for (const [binding, wrapper] of Object.entries(BINDINGS)) {
          for (const [shape, head] of Object.entries(FOR_WRITES)) {
            cases.push({ src: prelude + wrapper.replace('@C@', head), label: `${binding} | ${shape}`, file: 'c.tsx' })
          }
        }
        runUses(cases, out, known)
        expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
        expect(out.checked).toBeGreaterThan(atLeast(Object.keys(BINDINGS).length * 3))
      })
    })
  }
})

/**
 * Destructured props as the tracked binding (`count` is the prop): where the
 * pattern is replaced, every read became a `props.<key>` read and nothing
 * refers to the removed binding; where it is kept (a write, a `var` of the
 * name), the prop's uses are exactly as written; a shadowing binding of the
 * name is untouched either way. Read shapes in every container, write shapes
 * in three.
 */
const PROP_KEY: Record<string, string> = { 'prop: renamed': 'total', 'prop: nested': 'data.count' }

function runProp(all: readonly Case[], binding: string, out: Outcome): void {
  const cases = sample(all)
  const key = PROP_KEY[binding] ?? 'count'
  const inputs = resolvePropUsesMany(cases.map((c) => ({ code: c.src, file: c.file! })), 'count', key)
  const pending: Array<{ src: string; label: string; file: string; input: (typeof inputs)[number]; code: string }> = []
  cases.forEach(({ src, label, file }, i) => {
    const input = inputs[i]!
    if (input.invalid !== null) {
      out.invalid.push(`${label}: ${input.invalid}`)
      return
    }
    const js = transformPlain(src, file!, {})
    if (!js) throw new Error(`[test] not a Plain Mode module: ${label}`)
    if (nativePlain && nativePlain(src, file!, null)?.code !== js.code) {
      out.mismatches.push(`${label}: Rust ≢ JS`)
      return
    }
    pending.push({ src, label, file: file!, input, code: js.code })
  })
  const outputs = resolvePropUsesMany(pending.map(({ code, file }) => ({ code, file })), 'count', key)
  pending.forEach(({ src, label, input, code }, i) => {
    const output = outputs[i]!
    out.checked++
    const problems = output.invalid !== null ? [`output: ${output.invalid}`] : propProblems(input, output, src)
    if (problems.length > 0) out.mismatches.push(`${label}: ${problems.join('; ')}\n${code}`)
  })
}

/** Containers that put the read inside a nested component whose own parameter is \`props\` (see the skip below). */
const NESTED_PROPS_SHADOW = new Set(['component props default object', 'capitalized function prop default'])

describe('Plain Mode pre-pass — destructured props as the tracked binding (TypeScript checker)', () => {
  for (const [binding, wrapper] of Object.entries(PROP_BINDINGS)) {
    it(`${binding}: every read shape in every container`, { timeout: 120_000 }, () => {
      const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
      const cases: Case[] = []
      for (const [shape, read] of Object.entries(READ_SHAPES)) {
        for (const c of CONTAINERS) {
          // A module-only container (an export, a namespace) is not valid inside
          // a component.
          if (c.moduleOnly) continue
          // A nested component whose own parameter is \`props\`: the outer
          // prop's \`props.count\` then reads the INNER props (wrong on main
          // too; its own branch, fix/compiler-plain-nested-props).
          if (NESTED_PROPS_SHADOW.has(c.name)) continue
          // Not walked (an enum initializer): the output there is main's
          // (\`scripts/plain-no-regression.ts\` checks it byte for byte).
          if (c.name in PLAIN_NOT_WALKED) continue
          const src = PROPS_PRELUDE + wrapper.replace('@C@', c.src.replace('@J@', read))
          cases.push({ src, label: `${c.name} | ${binding} | ${shape}`, file: 'c.tsx' })
        }
      }
      runProp(cases, binding, out)
      expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
      expect(out.checked).toBeGreaterThan(atLeast(CONTAINERS.length))
    })

    it(`${binding}: every write shape`, { timeout: 120_000 }, () => {
      const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
      const shapes: Array<[string, string, string]> = [
        ...Object.entries(WRITE_SHAPES).map(([k, v]): [string, string, string] => [k, v, 'c.tsx']),
        ...Object.entries(WRITE_SHAPES_TS).map(([k, v]): [string, string, string] => [k, v, 'c.ts']),
      ]
      const cases: Case[] = []
      for (const [shape, write, file] of shapes) {
        for (const name of WRITE_GRID_CONTAINERS) {
          const c = CONTAINERS.find((x) => x.name === name)!
          const src = PROPS_PRELUDE + wrapper.replace('@C@', c.src.replace('@J@', write))
          cases.push({ src, label: `${name} | ${binding} | ${shape} | ${file}`, file })
        }
      }
      for (const [shape, head] of Object.entries(FOR_WRITES)) {
        cases.push({ src: PROPS_PRELUDE + wrapper.replace('@C@', head), label: `${binding} | ${shape}`, file: 'c.tsx' })
      }
      runProp(cases, binding, out)
      expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
      expect(out.checked).toBeGreaterThan(atLeast(40))
    })
  }

  it('a body var of the prop name, and a default against a body binding', () => {
    const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
    const cases: Array<[string, string]> = [
      ['prop: plain', 'export function Comp({ count }) { var count = String(count); return count }'],
      ['prop: plain', 'export function Comp({ count }) { if (x) { var count = 1 } return count }'],
      ['prop: plain', 'export function Comp({ count }) { var count; g(() => count) }'],
      ['prop: body form', 'export function Comp(props) { let { count } = props; count = 1; return count }'],
    ]
    for (const [binding, src] of cases) runProp([{ src: PROPS_PRELUDE + src, label: src, file: 'c.tsx' }], binding, out)
    expect(out.mismatches, out.mismatches.join('\n\n')).toEqual([])
    expect(out.checked).toBe(cases.length)
  })

  // Liveness (second review): kept exactly when an inner binding re-binds a
  // free name of the pasted text, never otherwise — the value oracle alone
  // passes a pattern kept for no reason.
  it('a prop read inside an inner binding stays live unless that binding re-binds a pasted name', { timeout: 120_000 }, () => {
    const wrong: string[] = []
    let checked = 0
    const all = sample(livenessInputs())
    const inputs = resolvePropUsesMany(all.map(({ src }) => ({ code: src })), 'count', 'count')
    const pending: Array<{ label: string; src: string; keep: boolean; input: (typeof inputs)[number]; code: string }> = []
    all.forEach(({ label, src, keep }, i) => {
      const input = inputs[i]!
      if (input.invalid !== null) {
        wrong.push(`${label}: input ${input.invalid}`)
        return
      }
      const js = transformPlain(src, 'c.tsx', {})!
      if (nativePlain && nativePlain(src, 'c.tsx', null)?.code !== js.code) {
        wrong.push(`${label}: Rust ≢ JS`)
        return
      }
      pending.push({ label, src, keep, input, code: js.code })
    })
    const outputs = resolvePropUsesMany(pending.map(({ code }) => ({ code })), 'count', 'count')
    pending.forEach(({ label, src, keep, input, code }, i) => {
      const output = outputs[i]!
      checked++
      const problems = output.invalid !== null ? [`output: ${output.invalid}`] : propProblems(input, output, src, keep)
      if (output.kept !== keep) problems.push(keep ? 'live, but a pasted name is re-bound at the read' : 'kept for no reason')
      if (problems.length > 0) wrong.push(`${label}: ${problems.join('; ')}\n${code}`)
    })
    expect(wrong, wrong.slice(0, 20).join('\n\n')).toEqual([])
    expect(checked).toBe(all.length)
  })
})

/**
 * The grids above check many cases in one TypeScript program. That is only
 * sound if a case gets the answer it would get in a program of its own.
 */
describe('the scope oracle — one shared program answers as a program per case does', () => {
  it('every 16th case of a write grid', () => {
    const cases: Array<{ code: string; file: string }> = []
    const shapes = [
      ...Object.values(WRITE_SHAPES).map((write): [string, string] => [write, 'c.tsx']),
      ...Object.values(WRITE_SHAPES_TS).map((write): [string, string] => [write, 'c.ts']),
    ]
    for (const [write, file] of shapes) {
      for (const c of CONTAINERS) cases.push({ code: PRELUDE + BINDINGS.parameter!.replace('@C@', c.src.replace('@J@', write)), file })
    }
    const picked = cases.filter((_, i) => i % 16 === 0)
    const together = resolveUsesMany(picked, 'count')
    expect(picked.length).toBeGreaterThan(100)
    expect(together).toEqual(picked.map(({ code, file }) => resolveUses(code, 'count', file)))
  })

  it('a script beside a module does not give the module its globals', () => {
    // Alone, the free `count` in the component resolves to nothing. A script
    // in the same program would declare a global `count` for it to find.
    const component = `${PROPS_PRELUDE}export function Comp({ total }) { return count + total }`
    const script = 'var count = 2\ncount = 3'
    const alone = resolvePropUsesMany([{ code: component }], 'count', 'count')[0]!
    const [beside] = resolvePropUsesMany([{ code: component }, { code: script }], 'count', 'count')
    expect(alone.unresolved).toBe(1)
    expect(beside).toEqual(alone)
    expect(resolveUsesMany([{ code: `${PRELUDE}count = 1` }, { code: script }], 'count')[1]).toEqual(resolveUses(script, 'count'))
  })
})
