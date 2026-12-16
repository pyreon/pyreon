/**
 * The Plain Mode pre-pass NO-REGRESSION rule: for every input, if a base
 * build's output agrees with the TypeScript checker (it rewrites exactly the
 * reads of the plain state, and parses), this tree's output must agree too —
 * per backend (base JS vs this JS, base native vs this native).
 *
 *   bun packages/core/compiler/scripts/plain-no-regression.ts \
 *     --base=/path/to/main/pyreon-compiler.node --base-js=/path/to/main/compiler/src/plain.ts
 *
 * Inputs: every container × every binding position (the oracle test's grid
 * plus the namespace / enum bindings), the oracle test's whole programs, the
 * #5127 reviews' probe programs, and the container site of each fuzz seed
 * (`--seeds=N`, default 1000). Exit code 1 on any regression. `--head=<.node>`
 * and `--head-js=<plain.ts>` compare another build than this tree (to check
 * the rule itself catches a known regression).
 */
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { transformPlain } from '../src/plain'
import { CONTAINERS } from '../src/tests/_containers'
import { generate } from '../src/tests/_plain-fuzz'
import {
  BINDINGS,
  EXTRA,
  NAMESPACE_BINDINGS,
  PRELUDE,
  REVIEW_PROBES,
  resolveReads,
  rewrittenReads,
} from '../src/tests/_scope-oracle'

type Plain = (code: string) => string | null
type NativePlain = (code: string, filename: string, known: null) => { code: string } | null

const arg = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

const baseArg = arg('base')
const baseJsArg = arg('base-js')
if (!baseArg || !baseJsArg) throw new Error('[Pyreon] plain-no-regression: pass --base=<main .node> and --base-js=<main plain.ts>')
const seeds = Number(arg('seeds') ?? 1000)

const requireAddon = createRequire(import.meta.url)
const pkgDir = dirname(dirname(fileURLToPath(import.meta.url)))

const headNative = requireAddon(arg('head') ? resolve(arg('head')!) : join(pkgDir, 'native', 'pyreon-compiler.node')) as {
  transformPlain: NativePlain
}

const headJs = arg('head-js')
  ? ((await import(resolve(arg('head-js')!))) as { transformPlain: typeof transformPlain }).transformPlain
  : transformPlain

const baseNative = requireAddon(resolve(baseArg)) as { transformPlain: NativePlain }
const baseJs = ((await import(resolve(baseJsArg))) as { transformPlain: typeof transformPlain }).transformPlain

const run = (f: () => string | null | undefined): string | null => {
  try {
    return f() ?? null
  } catch {
    return null
  }
}

const backends: Record<string, { base: Plain; head: Plain }> = {
  JS: { base: (c) => run(() => baseJs(c, 'c.tsx')?.code), head: (c) => run(() => headJs(c, 'c.tsx')?.code) },
  Rust: {
    base: (c) => run(() => baseNative.transformPlain(c, 'c.tsx', null)?.code),
    head: (c) => run(() => headNative.transformPlain(c, 'c.tsx', null)?.code),
  },
}

/** Does `out` parse and rewrite exactly the occurrences the checker resolves to the state? */
function agrees(out: string | null, expected: boolean[], name: string, outFrom: number): boolean {
  if (out === null || parseSync('out.tsx', out).errors.length > 0) return false
  const got = rewrittenReads(out, name, outFrom)

  return got.length === expected.length && got.every((r, i) => r === expected[i])
}

const tally: Record<string, { cases: number; baseAgrees: number; headAgrees: number; improved: number; regressions: string[] }> = {
  JS: { cases: 0, baseAgrees: 0, headAgrees: 0, improved: 0, regressions: [] },
  Rust: { cases: 0, baseAgrees: 0, headAgrees: 0, improved: 0, regressions: [] },
}

let invalid = 0

function check(label: string, src: string, name = 'count', marker: string | null = null): void {
  const from = marker ? src.indexOf(marker) : 0
  if (from < 0) return
  const oracle = resolveReads(src, name, from)
  if (oracle.invalid !== null) {
    invalid++
    return
  }
  for (const [backend, { base, head }] of Object.entries(backends)) {
    const t = tally[backend]!
    const b = base(src)
    const h = head(src)
    const bOk = agrees(b, oracle.reads, name, marker && b ? b.indexOf(marker) : 0)
    const hOk = agrees(h, oracle.reads, name, marker && h ? h.indexOf(marker) : 0)
    t.cases++
    if (bOk) t.baseAgrees++
    if (hOk) t.headAgrees++
    if (bOk && !hOk) t.regressions.push(`${label} (${name})`)
    if (!bOk && hOk) t.improved++
  }
}

for (const [binding, wrapper] of Object.entries({ ...BINDINGS, ...NAMESPACE_BINDINGS })) {
  for (const c of CONTAINERS) check(`${c.name} | ${binding}`, PRELUDE + wrapper.replace('@C@', c.src.replace('@J@', 'g(count)')))
}

for (const [label, src] of Object.entries(EXTRA)) check(label, src)
REVIEW_PROBES.forEach((p, i) => check(`review probe ${i}: ${p.split('\n')[0]}`, PRELUDE + p))

for (let seed = 1; seed <= seeds; seed++) {
  const code = generate(seed)
  if (!code.includes('/*site*/')) continue
  for (const m of code.matchAll(/^let (\w+) = /gm)) check(`fuzz seed ${seed}`, code, m[1]!, '/*site*/')
}

console.log(`[plain-no-regression] oracle-invalid inputs skipped: ${invalid}`)
let failed = false

for (const [backend, t] of Object.entries(tally)) {
  console.log(
    `${backend}: ${t.cases} cases — base agrees on ${t.baseAgrees}, this tree on ${t.headAgrees}; ${t.improved} improved, ${t.regressions.length} regressed`,
  )
  for (const r of t.regressions) console.log(`  REGRESSION ${r}`)
  if (t.regressions.length > 0) failed = true
}

if (failed) process.exit(1)
