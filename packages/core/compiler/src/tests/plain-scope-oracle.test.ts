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
  resolvePropUses,
  REVIEW_PROBES_3,
  resolveReads,
  resolveUses,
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

function run(src: string, label: string, out: Outcome, known: string[] | null = null): void {
  const oracle = resolveReads(src, 'count')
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
  if (rewritten.some((r, i) => r !== oracle.reads[i])) {
    out.mismatches.push(`${label}\n  oracle    ${JSON.stringify(oracle.reads)}\n  pre-pass  ${JSON.stringify(rewritten)}\n${js.code}`)
  }
}

describe('Plain Mode pre-pass — a shadowed name is never rewritten (TypeScript checker oracle)', () => {
  for (const [mode, { prelude, known }] of Object.entries(MODES)) {
    describe(mode, () => {
      for (const [binding, wrapper] of Object.entries(BINDINGS)) {
        it(binding, { timeout: 120_000 }, () => {
          const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
          for (const [shape, read] of Object.entries(READ_SHAPES)) {
            for (const c of CONTAINERS) {
              if (c.name in PLAIN_NOT_WALKED) continue
              const src = prelude + wrapper.replace('@C@', c.src.replace('@J@', read))
              run(src, `${c.name} | ${binding} | ${shape}`, out, known)
            }
          }
          expect(out.mismatches, out.mismatches.join('\n\n')).toEqual([])
          // A changed occurrence count is never a silent pass: each is listed with its reason.
          expect(out.countChanged.filter((l) => !(l.split(' | ')[0]! in COUNT_CHANGES))).toEqual([])
          // Most containers form a valid program in every binding position.
          expect(out.checked, JSON.stringify(out)).toBeGreaterThan(CONTAINERS.length)
        })
      }
    })
  }

  it('whole programs: overloads, declare functions, decorators, try bodies, import-equals', () => {
    const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
    for (const [label, src] of Object.entries(EXTRA)) run(src, label, out)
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
      run(src, probe, out, imported ? ['count'] : null)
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
function runUses(src: string, label: string, out: Outcome, known: string[] | null, file: string): void {
  const input = resolveUses(src, 'count', file)
  if (input.invalid !== null) {
    out.invalid.push(`${label}: ${input.invalid}`)
    return
  }
  const js = transformPlain(src, file, known ? { knownSignals: known } : {})
  if (!js) throw new Error(`[test] not a Plain Mode module: ${label}`)
  if (nativePlain) {
    const rs = nativePlain(src, file, known)
    if (rs?.code !== js.code) {
      out.mismatches.push(`${label}: Rust ≢ JS\n--- JS\n${js.code}\n--- Rust\n${rs?.code}`)
      return
    }
  }
  const output = resolveUses(js.code, 'count', file)
  out.checked++
  const problems = output.invalid !== null ? [`output: ${output.invalid}`] : useProblems(input, output, known !== null)
  if (problems.length > 0) out.mismatches.push(`${label}: ${problems.join('; ')}\n${js.code}`)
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
          for (const [shape, write, file] of shapes()) {
            for (const c of CONTAINERS) {
              if (c.name in PLAIN_NOT_WALKED) continue
              const src = prelude + BINDINGS[binding]!.replace('@C@', c.src.replace('@J@', write))
              runUses(src, `${c.name} | ${shape} | ${file}`, out, known, file)
            }
          }
          expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
          expect(out.checked, JSON.stringify(out.invalid.slice(0, 5))).toBeGreaterThan(CONTAINERS.length * 10)
        })
      }

      it('every shape under every binding', { timeout: 120_000 }, () => {
        const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
        for (const [binding, wrapper] of Object.entries(BINDINGS)) {
          for (const [shape, write, file] of shapes()) {
            for (const name of WRITE_GRID_CONTAINERS) {
              const c = CONTAINERS.find((x) => x.name === name)!
              const src = prelude + wrapper.replace('@C@', c.src.replace('@J@', write))
              runUses(src, `${name} | ${binding} | ${shape} | ${file}`, out, known, file)
            }
          }
        }
        expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
        expect(out.checked).toBeGreaterThan(Object.keys(BINDINGS).length * 40)
      })

      it('for-in / for-of heads stay as written, wrapped or not, under every binding', () => {
        const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
        for (const [binding, wrapper] of Object.entries(BINDINGS)) {
          for (const [shape, head] of Object.entries(FOR_WRITES)) {
            runUses(prelude + wrapper.replace('@C@', head), `${binding} | ${shape}`, out, known, 'c.tsx')
          }
        }
        expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
        expect(out.checked).toBeGreaterThan(Object.keys(BINDINGS).length * 3)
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

function runProp(src: string, label: string, binding: string, out: Outcome, file: string): void {
  const key = PROP_KEY[binding] ?? 'count'
  const input = resolvePropUses(src, 'count', key, file)
  if (input.invalid !== null) {
    out.invalid.push(`${label}: ${input.invalid}`)
    return
  }
  const js = transformPlain(src, file, {})
  if (!js) throw new Error(`[test] not a Plain Mode module: ${label}`)
  if (nativePlain && nativePlain(src, file, null)?.code !== js.code) {
    out.mismatches.push(`${label}: Rust ≢ JS`)
    return
  }
  const output = resolvePropUses(js.code, 'count', key, file)
  out.checked++
  const problems = output.invalid !== null ? [`output: ${output.invalid}`] : propProblems(input, output, src)
  if (problems.length > 0) out.mismatches.push(`${label}: ${problems.join('; ')}\n${js.code}`)
}

/** Containers that put the read inside a nested component whose own parameter is \`props\` (see the skip below). */
const NESTED_PROPS_SHADOW = new Set(['component props default object', 'capitalized function prop default'])

describe('Plain Mode pre-pass — destructured props as the tracked binding (TypeScript checker)', () => {
  for (const [binding, wrapper] of Object.entries(PROP_BINDINGS)) {
    it(`${binding}: every read shape in every container`, { timeout: 120_000 }, () => {
      const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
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
          runProp(src, `${c.name} | ${binding} | ${shape}`, binding, out, 'c.tsx')
        }
      }
      expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
      expect(out.checked).toBeGreaterThan(CONTAINERS.length)
    })

    it(`${binding}: every write shape`, { timeout: 120_000 }, () => {
      const out: Outcome = { checked: 0, mismatches: [], countChanged: [], invalid: [] }
      const shapes: Array<[string, string, string]> = [
        ...Object.entries(WRITE_SHAPES).map(([k, v]): [string, string, string] => [k, v, 'c.tsx']),
        ...Object.entries(WRITE_SHAPES_TS).map(([k, v]): [string, string, string] => [k, v, 'c.ts']),
      ]
      for (const [shape, write, file] of shapes) {
        for (const name of WRITE_GRID_CONTAINERS) {
          const c = CONTAINERS.find((x) => x.name === name)!
          const src = PROPS_PRELUDE + wrapper.replace('@C@', c.src.replace('@J@', write))
          runProp(src, `${name} | ${binding} | ${shape} | ${file}`, binding, out, file)
        }
      }
      for (const [shape, head] of Object.entries(FOR_WRITES)) {
        runProp(PROPS_PRELUDE + wrapper.replace('@C@', head), `${binding} | ${shape}`, binding, out, 'c.tsx')
      }
      expect(out.mismatches, out.mismatches.slice(0, 20).join('\n\n')).toEqual([])
      expect(out.checked).toBeGreaterThan(40)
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
    for (const [binding, src] of cases) runProp(PROPS_PRELUDE + src, src, binding, out, 'c.tsx')
    expect(out.mismatches, out.mismatches.join('\n\n')).toEqual([])
    expect(out.checked).toBe(cases.length)
  })

  // Liveness (second review): kept exactly when an inner binding re-binds a
  // free name of the pasted text, never otherwise — the value oracle alone
  // passes a pattern kept for no reason.
  it('a prop read inside an inner binding stays live unless that binding re-binds a pasted name', { timeout: 120_000 }, () => {
    const wrong: string[] = []
    let checked = 0
    for (const { label, src, keep } of livenessInputs()) {
      const input = resolvePropUses(src, 'count', 'count', 'c.tsx')
      if (input.invalid !== null) {
        wrong.push(`${label}: input ${input.invalid}`)
        continue
      }
      const js = transformPlain(src, 'c.tsx', {})!
      if (nativePlain && nativePlain(src, 'c.tsx', null)?.code !== js.code) {
        wrong.push(`${label}: Rust ≢ JS`)
        continue
      }
      const output = resolvePropUses(js.code, 'count', 'count', 'c.tsx')
      checked++
      const problems = output.invalid !== null ? [`output: ${output.invalid}`] : propProblems(input, output, src, keep)
      if (output.kept !== keep) problems.push(keep ? 'live, but a pasted name is re-bound at the read' : 'kept for no reason')
      if (problems.length > 0) wrong.push(`${label}: ${problems.join('; ')}\n${js.code}`)
    }
    expect(wrong, wrong.slice(0, 20).join('\n\n')).toEqual([])
    expect(checked).toBe(livenessInputs().length)
  })
})
