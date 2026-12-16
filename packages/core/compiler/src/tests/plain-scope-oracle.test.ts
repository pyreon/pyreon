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
  MODES,
  PRELUDE,
  PRELUDE_IMPORTED,
  READ_SHAPES,
  REVIEW_PROBES_3,
  resolveReads,
  rewrittenReads,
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
