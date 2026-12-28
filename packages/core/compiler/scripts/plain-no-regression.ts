/**
 * The Plain Mode pre-pass NO-REGRESSION rule: for every input, if a base
 * build's output agrees with the TypeScript checker (it rewrites exactly the
 * reads of the plain state, and parses), this tree's output must agree too —
 * per backend (base JS vs this JS, base native vs this native), with the state
 * declared in the module AND imported (passed as `knownSignals`).
 *
 *   bun packages/core/compiler/scripts/plain-no-regression.ts \
 *     --base=/path/to/main/pyreon-compiler.node --base-js=/path/to/main/compiler/src/plain.ts
 *
 * `--base` is the base build's native addon. `--base-js` is the base tree's
 * `src/plain.ts` — a checkout of `packages/core/compiler/src` (e.g.
 * `git archive origin/main packages/core/compiler/src | tar -x -C <dir>`) with
 * the workspace's `node_modules` reachable from it (symlink the repo root's
 * and the compiler package's into the same relative places); its sibling
 * `jsx.ts` is the base JSX transform for the full-pipeline check.
 *
 * Inputs: every container × every binding position (the oracle test's grid,
 * the namespace / enum bindings, an effect callback) × every read shape (a
 * read, a named function expression, a named class expression); the oracle
 * test's whole programs; the #5127 reviews' probe programs; the container site
 * of each fuzz seed (`--seeds=N`, default 1000). Each under `.tsx`, and under
 * `.ts` / `.jsx` / `.pyreon` wherever this tree's pre-pass accepts it.
 *
 * Writes (#5149): every container × binding × write shape (`=`, compound,
 * logical, `++` / `--`, destructuring, through every `as` / `!` /
 * `satisfies` / `<T>` / parenthesis), and every for-in / for-of head ×
 * binding, checked by the use oracle (`resolveUses` on the source and on each
 * output — both directions, see `useProblems`): if the base output passes,
 * this tree's must too.
 *
 * Destructured props (#5149 review): `count` as a prop of a component —
 * plain, renamed, defaulted, beside a rest, nested, the body form — × every
 * container × every read and write shape, judged by the prop oracle
 * (`propProblems`: replaced by `props` reads where safe, kept as written
 * where written, re-declared or a pasted name is re-bound, never a
 * reference to a removed binding). Plus the liveness inputs (`livenessInputs`:
 * a prop read inside a callback / closure / method parameter, a block, catch
 * or for-of binding, a nested function's `var`, named like another prop, the
 * state, the prop or `props`; defaults that read other props). For every
 * props input, where the base reads the prop live and correctly this tree
 * must too (not kept, no fewer `props.<key>` reads, the same `return () =>`
 * tail wrappers); a violation is a regression, counted on its own line.
 *
 * Also: every input through the full `transformJSX` pipeline on both backends
 * (pre-pass + JSX transform), each outcome reported as ok / backends differ /
 * throws / output does not parse (an input whose own source does not parse is
 * skipped); an input ok on the base build must be ok here too. And a
 * case whose output changes the NUMBER of occurrences is reported as its own
 * class with a reason — an unexplained one fails, never passes.
 *
 * `--head=<.node>` / `--head-js=<plain.ts>` compare another build than this
 * tree (to check the rule catches a known regression). Exit 1 on any
 * regression, full-pipeline divergence or unexplained occurrence change.
 */
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { transformJSX_JS } from '../src/jsx'
import { transformPlain } from '../src/plain'
import { CONTAINERS, PLAIN_NOT_WALKED } from '../src/tests/_containers'
import { generate } from '../src/tests/_plain-fuzz'
import {
  BINDINGS,
  EXTRA,
  FOR_WRITES,
  MODES,
  NAMESPACE_BINDINGS,
  PRELUDE,
  PROP_BINDINGS,
  livenessInputs,
  rebindsBodyProps,
  PROPS_PRELUDE,
  propProblems,
  resolvePropUses,
  READ_SHAPES,
  REVIEW_PROBES,
  REVIEW_PROBES_3,
  resolveReads,
  resolveUses,
  rewrittenReads,
  useProblems,
  WRITE_SHAPES,
  WRITE_SHAPES_TS,
} from '../src/tests/_scope-oracle'

type NativeModule = {
  transformPlain: (code: string, filename: string, known: string[] | null) => { code: string } | null
  transformJsx: (code: string, filename: string, ssr: boolean, known: string[] | null) => { code: string }
}

type Plain = (code: string, file: string, known: string[] | null) => string | null

const arg = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

const baseArg = arg('base')
const baseJsArg = arg('base-js')
if (!baseArg || !baseJsArg) throw new Error('[Pyreon] plain-no-regression: pass --base=<main .node> and --base-js=<main plain.ts>')
const seeds = Number(arg('seeds') ?? 1000)

const requireAddon = createRequire(import.meta.url)
const pkgDir = dirname(dirname(fileURLToPath(import.meta.url)))
const headNative = requireAddon(arg('head') ? resolve(arg('head')!) : join(pkgDir, 'native', 'pyreon-compiler.node')) as NativeModule
const baseNative = requireAddon(resolve(baseArg)) as NativeModule
const load = async (p: string): Promise<typeof transformPlain> => ((await import(resolve(p))) as { transformPlain: typeof transformPlain }).transformPlain
const baseJs = await load(baseJsArg)
const baseJsx = ((await import(join(dirname(resolve(baseJsArg)), 'jsx.ts'))) as { transformJSX_JS: typeof transformJSX_JS }).transformJSX_JS
const headJs = arg('head-js') ? await load(arg('head-js')!) : transformPlain

const run = (f: () => string | null | undefined): string | null => {
  try {
    return f() ?? null
  } catch {
    return null
  }
}

const jsPlain = (impl: typeof transformPlain): Plain => (c, f, k) => run(() => impl(c, f, k ? { knownSignals: k } : {})?.code)
const nativePlain = (m: NativeModule): Plain => (c, f, k) => run(() => m.transformPlain(c, f, k)?.code)

const backends: Record<string, { base: Plain; head: Plain }> = {
  JS: { base: jsPlain(baseJs), head: jsPlain(headJs) },
  Rust: { base: nativePlain(baseNative), head: nativePlain(headNative) },
}

const parses = (out: string, file: string): boolean =>
  parseSync(file.endsWith('.ts') ? 'out.ts' : 'out.tsx', out).errors.length === 0

/** The language the pre-pass parses a file as (`.pyreon` is JSX). */
const langOf = (file: string): 'ts' | 'tsx' | 'jsx' => (file.endsWith('.ts') ? 'ts' : file.endsWith('.tsx') ? 'tsx' : 'jsx')

/** A filename variant runs only on a source that is valid in that file's language. */
const validAs = (src: string, file: string): boolean =>
  parseSync(file, src, { sourceType: 'module', lang: langOf(file) }).errors.length === 0

/** Why an output's occurrence count differs from the source's (never a pass). */
function countChangeReason(out: string): string {
  if (/\?\? \(/.test(out)) return 'a props default is re-emitted at each read site'
  if (/\} catch \{\}/.test(out)) return 'an effect prologue adds a tracked read'
  if (/\.set\(/.test(out)) return 'a write becomes .set(); a compound or update write also reads'

  return 'UNEXPLAINED'
}

type Tally = {
  cases: number
  baseAgrees: number
  headAgrees: number
  improved: number
  regressions: string[]
  countChanges: Map<string, string[]>
}

const newTally = (): Tally => ({ cases: 0, baseAgrees: 0, headAgrees: 0, improved: 0, regressions: [], countChanges: new Map() })
const tally: Record<string, Record<string, Tally>> = {}
for (const mode of Object.keys(MODES)) tally[mode] = { JS: newTally(), Rust: newTally() }
/** The write class (use oracle), per mode and backend. */
const writeTally: Record<string, Record<string, Tally>> = {}
for (const mode of Object.keys(MODES)) writeTally[mode] = { JS: newTally(), Rust: newTally() }
const files = { accepted: 0, skipped: 0 }
/** Full-pipeline outcome of one build: the same output on both backends that parses, or why not. */
type PipelineOutcome = 'ok' | 'backends differ' | 'throws' | 'output does not parse'

const pipeline = {
  cases: 0,
  sourceInvalid: 0,
  base: new Map<PipelineOutcome, number>(),
  head: new Map<PipelineOutcome, number>(),
  divergences: [] as string[],
}

/** The props class (no mode: the props rewrite does not depend on imported state), per backend. */
const propTally: Record<string, Tally> = { JS: newTally(), Rust: newTally() }
let invalid = 0

function agrees(out: string | null, expected: boolean[], name: string, outFrom: number, file: string): boolean {
  if (out === null || !parses(out, file)) return false
  const got = rewrittenReads(out, name, outFrom, file)

  return got.length === expected.length && got.every((r, i) => r === expected[i])
}

/** One input: its mode, label, source, known signals, the name to check and an optional region marker. */
type Input = { mode: string; label: string; src: string; known: string[] | null; name?: string; marker?: string | null }

/** Does this file variant run (a source valid in that language, one this tree's pre-pass takes)? */
function accepted(src: string, file: string, known: string[] | null): boolean {
  if (file === 'c.tsx') return true
  const h = validAs(src, file) ? backends.JS!.head(src, file, known) : null
  const ok = h !== null && parses(h, file)
  if (ok) files.accepted++
  else files.skipped++

  return ok
}

/** Base vs this tree on one file variant, per backend. */
function checkFile(input: Input, file: string, from: number): void {
  const { mode, label, src, known, name = 'count', marker = null } = input
  // The oracle parses the source as this file's language does.
  const oracle = resolveReads(src, name, from, file)
  if (oracle.invalid !== null) return
  const at = (out: string | null): number => (marker && out ? out.indexOf(marker) : 0)
  for (const [backend, { base, head }] of Object.entries(backends)) {
    const t = tally[mode]![backend]!
    const b = base(src, file, known)
    const h = head(src, file, known)
    const bOk = agrees(b, oracle.reads, name, at(b), file)
    const hOk = agrees(h, oracle.reads, name, at(h), file)
    t.cases++
    if (bOk) t.baseAgrees++
    if (hOk) t.headAgrees++
    if (bOk && !hOk) t.regressions.push(`${label} [${file}] (${name})`)
    if (!bOk && hOk) t.improved++
    if (h !== null && rewrittenReads(h, name, at(h), file).length !== oracle.reads.length) {
      const reason = countChangeReason(h)
      t.countChanges.set(reason, [...(t.countChanges.get(reason) ?? []), `${label} [${file}]`])
    }
  }
}

/**
 * The full pipeline (pre-pass + JSX transform), each backend its own: JS ≡
 * native and parses — required wherever the base pipeline had that already.
 */
function checkPipeline({ mode, label, src, known }: Input): void {
  // An input whose own source does not parse says nothing about the pipeline.
  if (!parses(src, 'c.tsx')) {
    pipeline.sourceInvalid++
    return
  }
  pipeline.cases++
  const outcome = (plainJs: typeof transformPlain, jsx: typeof transformJSX_JS, native: NativeModule): PipelineOutcome => {
    const opts = known ? { knownSignals: known } : {}
    const js = run(() => jsx(plainJs(src, 'c.tsx', opts)?.code ?? src, 'c.tsx', opts).code)
    const rs = run(() => native.transformJsx(native.transformPlain(src, 'c.tsx', known)?.code ?? src, 'c.tsx', false, known).code)
    if (js === null || rs === null) return 'throws'
    if (js !== rs) return 'backends differ'

    return parses(js, 'c.tsx') ? 'ok' : 'output does not parse'
  }
  const b = outcome(baseJs, baseJsx, baseNative)
  const h = outcome(headJs, transformJSX_JS, headNative)
  pipeline.base.set(b, (pipeline.base.get(b) ?? 0) + 1)
  pipeline.head.set(h, (pipeline.head.get(h) ?? 0) + 1)
  if (b === 'ok' && h !== 'ok') pipeline.divergences.push(`${mode} | ${label}: ${h}`)
}

/** Liveness regressions per backend: the base read the prop live and correctly, this tree does not. */
const livenessLost: Record<string, string[]> = { JS: [], Rust: [] }
/** Keep violations per backend: an input built to need a keep (a pasted name re-bound at the read) that this tree reads live. */
const keepLost: Record<string, string[]> = { JS: [], Rust: [] }

/** An output's verdict: correct by the prop oracle, and how it reads the prop. */
type PropVerdict = { ok: boolean; live: boolean; propsReads: number; wrappers: number }

/** The liveness and keep checks of one props input on one backend. */
function tallyLiveness(backend: string, b: PropVerdict, h: PropVerdict, allowKeep: boolean, entry: string): void {
  // A liveness input built to re-bind a free name of the pasted text
  // (\`allowKeep\`): the base's live output reads the inner binding there,
  // which the prop oracle (it tracks the prop's own name) cannot see — not
  // a correct baseline.
  if (b.ok && b.live && !allowKeep && (!h.live || h.propsReads < b.propsReads || h.wrappers !== b.wrappers)) {
    livenessLost[backend]!.push(entry)
  }
  // Built so a pasted name is re-bound at the read: live output reads the
  // inner binding, whatever the value oracle says — the pattern must be kept.
  if (allowKeep && h.live) keepLost[backend]!.push(entry)
}

/**
 * A destructured-prop input: base vs this tree by the prop oracle, per backend.
 * Liveness too: where the base is correct and reads the prop live (pattern
 * replaced), this tree must as well — not kept, no fewer \`props.<key>\`
 * reads, the same reactive tail wrappers (\`return () =>\`). The value
 * oracle alone passes a pattern kept for no reason.
 */
function checkProp(label: string, binding: string, src: string, file: string, allowKeep = false): void {
  const key = binding === 'prop: renamed' ? 'total' : binding === 'prop: nested' ? 'data.count' : 'count'
  const input = resolvePropUses(src, 'count', key, file)
  if (input.invalid !== null) {
    invalid++
    return
  }
  const verdicts = new Map<string | null, PropVerdict>()
  const verdict = (out: string | null): PropVerdict => {
    if (!verdicts.has(out)) {
      const output = out !== null && parses(out, file) ? resolvePropUses(out, 'count', key, file) : null
      const ok = output !== null && output.invalid === null && propProblems(input, output, src, allowKeep).length === 0
      verdicts.set(out, {
        ok,
        live: output !== null && !output.kept,
        propsReads: output?.propsReads ?? 0,
        wrappers: out === null ? 0 : (out.match(/return \(\) =>/g) ?? []).length,
      })
    }

    return verdicts.get(out)!
  }
  for (const [backend, { base, head }] of Object.entries(backends)) {
    const t = propTally[backend]!
    const b = verdict(base(src, file, null))
    const h = verdict(head(src, file, null))
    t.cases++
    if (b.ok) t.baseAgrees++
    if (h.ok) t.headAgrees++
    if (b.ok && !h.ok) t.regressions.push(`${label} [${file}]`)
    if (!b.ok && h.ok) t.improved++
    tallyLiveness(backend, b, h, allowKeep, `${label} [${file}]`)
  }
  if (file === 'c.tsx') checkPipeline({ mode: 'props', label, src, known: null })
}

function check(input: Input): void {
  const { src, name = 'count', marker = null } = input
  const from = marker ? src.indexOf(marker) : 0
  if (from < 0) return
  if (resolveReads(src, name, from).invalid !== null) {
    invalid++
    return
  }
  for (const file of ['c.tsx', 'c.ts', 'c.jsx', 'c.pyreon']) {
    if (accepted(src, file, input.known)) checkFile(input, file, from)
  }
  checkPipeline(input)
}

/**
 * A write input on one file variant: does each output pass the use oracle
 * (both directions)? Base vs this tree, per backend; an output both builds
 * share is judged once.
 */
function checkWriteFile({ mode, label, src, known }: Input, file: string): void {
  const input = resolveUses(src, 'count', file)
  if (input.invalid !== null) return
  const verdicts = new Map<string | null, boolean>()
  const passes = (out: string | null): boolean => {
    if (!verdicts.has(out)) {
      const output = out !== null && parses(out, file) ? resolveUses(out, 'count', file) : null
      verdicts.set(out, output !== null && output.invalid === null && useProblems(input, output, known !== null).length === 0)
    }

    return verdicts.get(out)!
  }
  for (const [backend, { base, head }] of Object.entries(backends)) {
    const t = writeTally[mode]![backend]!
    const bOk = passes(base(src, file, known))
    const hOk = passes(head(src, file, known))
    t.cases++
    if (bOk) t.baseAgrees++
    if (hOk) t.headAgrees++
    if (bOk && !hOk) t.regressions.push(`${label} [${file}]`)
    if (!bOk && hOk) t.improved++
  }
}

function checkWrite(input: Input, variants: string[]): void {
  if (resolveUses(input.src, 'count', variants[0]).invalid !== null) {
    invalid++
    return
  }
  for (const file of variants) {
    if (accepted(input.src, file, input.known)) checkWriteFile(input, file)
  }
  if (variants.includes('c.tsx')) checkPipeline(input)
}

/** An effect callback around the container (its total-tracking prologue). */
const EFFECT = 'effect(() => {\n@C@\n})'

/**
 * A props input whose read Plain Mode does not walk (an enum initializer):
 * the removed local is read there, on main too, so it is not a props-class
 * input — this tree's output must be exactly the base's.
 */
const enumDiffers: Record<string, string[]> = { JS: [], Rust: [] }
let enumCases = 0
function checkNotWalked(label: string, src: string): void {
  enumCases++
  for (const [backend, { base, head }] of Object.entries(backends)) {
    if (head(src, 'c.tsx', null) !== base(src, 'c.tsx', null)) enumDiffers[backend]!.push(label)
  }
}

for (const [binding, wrapper] of Object.entries(PROP_BINDINGS)) {
  for (const c of CONTAINERS) {
    if (c.moduleOnly) continue
    const place = (shape: string): string => PROPS_PRELUDE + wrapper.replace('@C@', c.src.replace('@J@', shape))
    if (c.name in PLAIN_NOT_WALKED) {
      for (const [shape, w] of Object.entries({ ...READ_SHAPES, ...WRITE_SHAPES })) checkNotWalked(`${c.name} | ${binding} | ${shape}`, place(w))
      continue
    }
    for (const [shape, w] of Object.entries({ ...READ_SHAPES, ...WRITE_SHAPES })) checkProp(`${c.name} | ${binding} | ${shape}`, binding, place(w), 'c.tsx', rebindsBodyProps(binding, c.src, w))
    for (const [shape, w] of Object.entries(WRITE_SHAPES_TS)) checkProp(`${c.name} | ${binding} | ${shape}`, binding, place(w), 'c.ts', rebindsBodyProps(binding, c.src, w))
  }
  for (const [shape, head] of Object.entries(FOR_WRITES)) checkProp(`for head | ${binding} | ${shape}`, binding, PROPS_PRELUDE + wrapper.replace('@C@', head), 'c.tsx')
}

for (const { label, src, keep } of livenessInputs()) checkProp(label, 'prop: plain', src, 'c.tsx', keep)

/** More enum shapes: a member named like the prop, merged declarations, an enum named like a member. */
const ENUM_READS = ['enum E { A = count }', 'enum E { A = count, B = A }', 'enum E { A = 1 }\nenum E { B = g(count) }', 'enum count2 { A = count }']
for (const [binding, wrapper] of Object.entries(PROP_BINDINGS)) {
  for (const e of ENUM_READS) checkNotWalked(`enum | ${binding} | ${e}`, PROPS_PRELUDE + wrapper.replace('@C@', `${e}\nconst seen = count`))
}

for (const [mode, { prelude, known }] of Object.entries(MODES)) {
  const withEffect = prelude.replace("import { state } from '@pyreon/core/plain'", "import { state, effect } from '@pyreon/core/plain'")
  const effectPrelude = withEffect === prelude ? `${prelude}import { effect } from '@pyreon/core/plain';\n` : withEffect
  for (const [binding, wrapper] of Object.entries({ ...BINDINGS, ...NAMESPACE_BINDINGS, 'inside an effect callback': EFFECT })) {
    const pre = wrapper === EFFECT ? effectPrelude : prelude
    for (const [shape, read] of Object.entries(READ_SHAPES)) {
      for (const c of CONTAINERS) {
        check({ mode, label: `${c.name} | ${binding} | ${shape}`, src: pre + wrapper.replace('@C@', c.src.replace('@J@', read)), known })
      }
    }
  }
  const swap = (src: string): string => (src.startsWith(PRELUDE) ? prelude + src.slice(PRELUDE.length) : src)
  for (const [label, src] of Object.entries(EXTRA)) check({ mode, label, src: swap(src), known })
  REVIEW_PROBES.forEach((p, i) => check({ mode, label: `review probe ${i}: ${p.split('\n')[0]}`, src: prelude + p, known }))
  // Writes through every wrapper; for-in / for-of heads.
  for (const [binding, wrapper] of Object.entries({ ...BINDINGS, ...NAMESPACE_BINDINGS })) {
    for (const c of CONTAINERS) {
      const place = (w: string): string => prelude + wrapper.replace('@C@', c.src.replace('@J@', w))
      for (const [shape, w] of Object.entries(WRITE_SHAPES)) {
        checkWrite({ mode, label: `${c.name} | ${binding} | ${shape}`, src: place(w), known }, ['c.tsx', 'c.ts', 'c.jsx', 'c.pyreon'])
      }
      for (const [shape, w] of Object.entries(WRITE_SHAPES_TS)) {
        checkWrite({ mode, label: `${c.name} | ${binding} | ${shape}`, src: place(w), known }, ['c.ts'])
      }
    }
    for (const [shape, head] of Object.entries(FOR_WRITES)) {
      checkWrite({ mode, label: `for head | ${binding} | ${shape}`, src: prelude + wrapper.replace('@C@', head), known }, ['c.tsx', 'c.ts', 'c.jsx', 'c.pyreon'])
    }
  }
  REVIEW_PROBES_3.forEach((p, i) => {
    const body = p.startsWith('KS:') ? p.slice(3) : p
    check({ mode, label: `review-3 probe ${i}: ${body.split('\n')[0]}`, src: prelude + body, known })
  })
  for (let seed = 1; seed <= seeds; seed++) {
    let code = generate(seed)
    if (!code.includes('/*site*/')) continue
    const names = [...code.matchAll(/^let (\w+) = /gm)].map((m) => m[1]!)
    // Imported mode: the seed's plain state is imported instead of declared.
    if (known) code = code.replace(/^let (\w+) = .*$/gm, (_, n: string) => `import { ${n} } from './store'`)
    for (const n of names) check({ mode, label: `fuzz seed ${seed}`, src: code, known: known ? names : null, name: n, marker: '/*site*/' })
  }
}

console.log(
  `[plain-no-regression] oracle-invalid inputs skipped: ${invalid}; extra filenames (.ts/.jsx/.pyreon) run: ${files.accepted}, not accepted by the pre-pass: ${files.skipped}`,
)

let failed = false

for (const [mode, byBackend] of Object.entries(tally)) {
  for (const [backend, t] of Object.entries(byBackend)) {
    console.log(
      `${mode} · ${backend}: ${t.cases} cases — base agrees on ${t.baseAgrees}, this tree on ${t.headAgrees}; ${t.improved} improved, ${t.regressions.length} regressed`,
    )
    for (const [reason, labels] of t.countChanges) {
      console.log(`  occurrence count changed (${reason}): ${labels.length}`)
      if (reason === 'UNEXPLAINED') {
        for (const l of labels) console.log(`    UNEXPLAINED ${l}`)
        failed = true
      }
    }
    // By class (binding position × read shape; the probe or seed otherwise).
    const classes = new Map<string, number>()
    for (const r of t.regressions) {
      const parts = r.replace(/ \[c\.\w+\] \(\w+\)$/, '').split(' | ')
      const key = parts.length >= 3 ? `${parts[1]} | ${parts[2]}` : parts[0]!.replace(/ \d+.*$/, '')
      classes.set(key, (classes.get(key) ?? 0) + 1)
    }
    for (const [k, n] of [...classes].sort((a, b) => b[1] - a[1])) console.log(`  regressed class: ${k} — ${n}`)
    for (const r of t.regressions.slice(0, 40)) console.log(`  REGRESSION ${r}`)
    if (t.regressions.length > 40) console.log(`  … ${t.regressions.length - 40} more`)
    if (t.regressions.length > 0) failed = true
  }
}

for (const [mode, byBackend] of Object.entries(writeTally)) {
  for (const [backend, t] of Object.entries(byBackend)) {
    console.log(
      `writes · ${mode} · ${backend}: ${t.cases} cases — base passes the use oracle on ${t.baseAgrees}, this tree on ${t.headAgrees}; ${t.improved} improved, ${t.regressions.length} regressed`,
    )
    const classes = new Map<string, number>()
    for (const r of t.regressions) {
      const parts = r.replace(/ \[c\.\w+\]$/, '').split(' | ')
      const key = `${parts[1]} | ${parts[2]}`
      classes.set(key, (classes.get(key) ?? 0) + 1)
    }
    for (const [k, n] of [...classes].sort((a, b) => b[1] - a[1])) console.log(`  regressed class: ${k} — ${n}`)
    for (const r of t.regressions.slice(0, 40)) console.log(`  REGRESSION ${r}`)
    if (t.regressions.length > 40) console.log(`  … ${t.regressions.length - 40} more`)
    if (t.regressions.length > 0) failed = true
  }
}

for (const [backend, t] of Object.entries(propTally)) {
  console.log(
    `props · ${backend}: ${t.cases} cases — base passes the prop oracle on ${t.baseAgrees}, this tree on ${t.headAgrees}; ${t.improved} improved, ${t.regressions.length} regressed`,
  )
  const classes = new Map<string, number>()
  for (const r of t.regressions) {
    const parts = r.replace(/ \[c\.\w+\]$/, '').split(' | ')
    classes.set(`${parts[1]} | ${parts[2]}`, (classes.get(`${parts[1]} | ${parts[2]}`) ?? 0) + 1)
  }
  for (const [k, n] of [...classes].sort((a, b) => b[1] - a[1])) console.log(`  regressed class: ${k} — ${n}`)
  for (const r of t.regressions.slice(0, 40)) console.log(`  REGRESSION ${r}`)
  if (t.regressions.length > 0) failed = true
  const lost = livenessLost[backend]!
  console.log(`props liveness · ${backend}: ${lost.length} input(s) the base reads live and correctly that this tree does not`)
  for (const r of lost.slice(0, 40)) console.log(`  LIVENESS LOST ${r}`)
  if (lost.length > 0) failed = true
  const unkept = keepLost[backend]!
  console.log(`props keep · ${backend}: ${unkept.length} input(s) built to need a keep that this tree reads live`)
  for (const r of unkept.slice(0, 40)) console.log(`  KEEP LOST ${r}`)
  if (unkept.length > 0) failed = true
}

for (const [backend, differs] of Object.entries(enumDiffers)) {
  console.log(`props not walked (enum) · ${backend}: ${enumCases} inputs, ${differs.length} whose output differs from the base's`)
  for (const d of differs.slice(0, 20)) console.log(`  ENUM DIFFERS ${d}`)
  if (differs.length > 0) failed = true
}

const outcomes = (m: Map<PipelineOutcome, number>): string =>
  (['ok', 'backends differ', 'throws', 'output does not parse'] as const).map((k) => `${k} ${m.get(k) ?? 0}`).join(', ')

console.log(
  `full pipeline (pre-pass + JSX, both backends): ${pipeline.cases} inputs (${pipeline.sourceInvalid} more skipped: the source itself does not parse)`,
)

console.log(`  base:      ${outcomes(pipeline.base)}`)
console.log(`  this tree: ${outcomes(pipeline.head)}`)
console.log(`  ok on base, not on this tree: ${pipeline.divergences.length}`)

for (const d of pipeline.divergences.slice(0, 20)) console.log(`  PIPELINE ${d}`)
if (pipeline.divergences.length > 0) failed = true
if (failed) process.exit(1)
