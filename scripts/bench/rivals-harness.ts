/**
 * Shared harness for the multi-library head-to-heads in
 * `packages/fundamentals/<pkg>/bench/*-rivals.ts` (bun / JavaScriptCore, or node /
 * V8 when the orchestrator is started with node: children use the same runtime).
 *
 * One bench file declares its arms (Pyreon + every rival), its ops and a
 * correctness gate, then calls `runRivalBench`. The same file is re-entered as a
 * child process for every timed cell.
 *
 * Measurement contract (see `.agents/guides/benchmarks/` for why each exists):
 *  - ONE fresh `bun` process per (op × arm × round). Only that arm's fixture is
 *    built, warmed and timed in it, so no arm runs after another's JIT or heap
 *    debt. Arm order is rotated per round and per op.
 *  - Every child is spawned with `NODE_ENV=production` in its environment, so
 *    production builds are selected at module init (ESM hoists imports above
 *    any in-file assignment; the env var is what makes this sound). The
 *    orchestrator re-executes itself under production when started without it.
 *  - CI95 is the CLUSTER bootstrap over processes
 *    (`examples/benchmark/cluster-bootstrap.ts`): samples from one process share
 *    its JIT tiering and heap layout, so the processes are the independent
 *    draws. With fewer than 3 rounds the interval cannot carry
 *    process-to-process variance and the run says so.
 *  - The correctness gate runs before any timing and throws on a mismatch. Each
 *    bench's gate must be able to fail a no-op arm (compare returned values or
 *    DOM read-back, not "did not throw").
 *  - A module-level `sink` in each bench defeats dead-code elimination; it is
 *    written to the child's stdout.
 *  - No forced GC (JSC jettisons compiled code on `Bun.gc(true)`).
 *  - Installed versions are read from each package.json at run time, never
 *    hard-coded.
 *
 * Verdict per op, printed twice: Pyreon against the BEST ranking rival (lowest median), and against the
 * best of ALL other arms, non-ranking ones included. The summary never prints a bare `win` for an op where
 * a non-ranking arm is ahead (`judgeOp`).
 * `ratio` = rival median ÷ Pyreon median (> 1 means Pyreon is faster). A win or
 * loss needs disjoint CI95s; overlap is a tie. One run is FIRST-PASS: a published
 * verdict needs two runs with disjoint CIs on a quiet machine.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus, loadavg, totalmem } from 'node:os'
import { dirname, join } from 'node:path'
import { clusterBootstrapCI95, medianOf } from '../../examples/benchmark/cluster-bootstrap'

/** `Bun.version` under bun; absent under node. */
declare const Bun: { version: string } | undefined

/**
 * Run a child to completion, capturing its output. `node:child_process` so the
 * same harness drives a bench under bun (JavaScriptCore) or under node (V8): the
 * children are re-entered with whatever runtime started the orchestrator.
 */
function run(
  cmd: string[],
  env: Record<string, string | undefined>,
  inherit: boolean,
): { stdout: string; stderr: string; exitCode: number } {
  const [bin, ...rest] = cmd
  const r = spawnSync(bin as string, rest, {
    env,
    encoding: 'utf8',
    maxBuffer: 64 * 2 ** 20,
    stdio: inherit ? 'inherit' : 'pipe',
  })

  return { stdout: r.stdout ?? '', stderr: r.stderr ?? '', exitCode: r.status ?? 1 }
}

export interface Arm<I extends string> {
  id: I
  /** Display name. */
  label: string
  /** npm package whose installed version is printed (omit for Pyreon). */
  pkg?: string
  /** `false` = shown but never the "best rival" (a floor or a diagnostic). */
  ranking?: boolean
}

/**
 * One timed call. It may carry `afterWindow`, which the harness calls OUTSIDE the timed region after the warmup and
 * after every timed window with the number of calls just made, so a bench can assert the work happened (a handler
 * count, a DOM read-back) in every window and throw when it did not.
 */
export type ArmFn = (() => void | Promise<void>) & { afterWindow?: (calls: number, where: string) => void }

export interface OpSpec<I extends string> {
  note?: string
  /** Arms that have no fair equivalent for this op, with the reason. */
  skip?: Partial<Record<I, string>>
  /** Timed calls per window (default 20,000). */
  iters?: number
  /** Windows per process (default 11). */
  runs?: number
  /** Untimed warm-up calls per process (default 2,000). */
  warmup?: number
  /** Each call does this many items of work; samples are reported per item. */
  divide?: number
  /** `true` when arm functions return a promise that must settle per call. */
  async?: boolean
  /** Builds the per-arm functions. Called once per child, in the child only. */
  make: (arm: I) => ArmFn | Promise<ArmFn>
}

export interface RivalBench<I extends string> {
  title: string
  /**
   * The bench file, re-entered as the child. Optional: by default the script the runtime is executing
   * (`process.argv[1]`), which is right under bun and under node. `import.meta.path` exists only in bun, so a bench
   * that passes it breaks when bundled for node.
   */
  file?: string | undefined
  pyreon: I
  arms: readonly Arm<I>[]
  ops: Record<string, OpSpec<I>>
  /** Throws on any mismatch. Runs once, in the orchestrator, before timing. */
  gate: () => void | Promise<void>
  /** Printed under the table. */
  footnotes?: readonly string[]
  /** Per-op unit label (default ns/op). */
  unit?: string
  /** Read the current `sink` (written to the child's stdout). */
  sink: () => unknown
}

const QUICK = process.argv.includes('--quick') || process.env.BENCH_QUICK === '1'
const roundsArg = process.argv.find((a) => a.startsWith('--rounds='))
/** Rounds: `--quick` → 1; else `--rounds=N`, else `BENCH_ROUNDS`, else 5. */
const ROUNDS = QUICK ? 1 : Number(roundsArg?.slice('--rounds='.length) ?? process.env.BENCH_ROUNDS ?? 5)
const now = (): number => Number(process.hrtime.bigint())

export interface Cell {
  median: number
  ci: [number, number]
  processes: number
}

function fmt(n: number): string {
  if (n >= 100_000) return `${(n / 1000).toFixed(0)}k`
  if (n >= 10_000) return `${(n / 1000).toFixed(1)}k`
  if (n >= 100) return n.toFixed(0)
  if (n >= 10) return n.toFixed(1)
  return n.toFixed(2)
}
const fmtCell = (c: Cell): string => `${fmt(c.median)} [${fmt(c.ci[0])}–${fmt(c.ci[1])}]`
const disjoint = (a: Cell, b: Cell): boolean => a.ci[1] < b.ci[0] || b.ci[1] < a.ci[0]

export type Verdict = 'win' | 'tie' | 'loss'
export interface Judged<I extends string> {
  id: I
  cell: Cell
  /** Rival median ÷ Pyreon median: above 1 means Pyreon is faster. */
  ratio: number
  disjoint: boolean
  verdict: Verdict
}
export interface OpJudgement<I extends string> {
  /** Against the fastest RANKING rival. `null` when no ranking rival was measured. */
  ranking: Judged<I> | null
  /** Against the fastest of ALL other arms, non-ranking floors and diagnostics included. */
  all: Judged<I> | null
  /**
   * What the summary may print. Never a bare `win` when an arm outside the ranking set is ahead: the
   * ranking-only result is then spelled out with the all-arms result beside it.
   */
  summary: string
}

/**
 * Judge one op twice: against the fastest ranking rival, and against the fastest of every other arm.
 *
 * A bench may mark an arm `ranking: false` when it does different work for the same result (a build-time
 * styling floor, a native baseline). That exclusion is a statement about what is comparable, and it must
 * not be able to hide a result: styler-floors once printed "win" for a row where every zero-runtime arm
 * was 4.7–14.8× ahead of Pyreon. So the second judgement always covers all arms and the summary carries it.
 */
export function judgeOp<I extends string>(
  pyreon: I,
  cells: ReadonlyMap<I, Cell>,
  isRanking: (id: I) => boolean,
): OpJudgement<I> {
  const p = cells.get(pyreon)
  if (!p) return { ranking: null, all: null, summary: 'not measured' }
  const others = [...cells.entries()].filter(([id]) => id !== pyreon).sort((x, y) => x[1].median - y[1].median)
  const judge = (entry: [I, Cell] | undefined): Judged<I> | null => {
    if (!entry) return null
    const [id, cell] = entry
    const ratio = cell.median / p.median
    const dj = disjoint(p, cell)
    return { id, cell, ratio, disjoint: dj, verdict: !dj ? 'tie' : ratio >= 1 ? 'win' : 'loss' }
  }
  const ranking = judge(others.find(([id]) => isRanking(id)))
  const all = judge(others[0])
  let summary: string
  if (!ranking) summary = all ? `${all.verdict} vs all arms (no ranking rival)` : 'not measured'
  else if (!all || all.id === ranking.id || all.verdict === ranking.verdict) summary = ranking.verdict
  else summary = `${ranking.verdict} vs ranking rivals; ${all.verdict} vs all arms`
  return { ranking, all, summary }
}

function banner(): string {
  const load = loadavg()
    .map((l) => l.toFixed(2))
    .join(' ')
  const ram = `${Math.round(totalmem() / 2 ** 30)} GiB`
  const engine = typeof Bun === 'undefined' ? `node ${process.version} (V8)` : `bun ${Bun.version} (JavaScriptCore)`

  return `${engine} · ${process.platform}/${process.arch} · ${cpus()[0]?.model ?? 'cpu?'} · ${ram} · loadavg ${load} · NODE_ENV=${process.env.NODE_ENV}`
}

/**
 * The installed version of `pkg` as seen from `file`. Node refuses `pkg/package.json` when the package's `exports` do not
 * list it (bun does not), so the fallback reads the nearest `node_modules/<pkg>/package.json` walking up from the file.
 */
function versionOf(file: string, pkg: string): string {
  try {
    return (createRequire(file)(`${pkg}/package.json`) as { version: string }).version
  } catch {
    for (let dir = dirname(file); ; dir = dirname(dir)) {
      const candidate = join(dir, 'node_modules', pkg, 'package.json')

      if (existsSync(candidate)) return (JSON.parse(readFileSync(candidate, 'utf8')) as { version: string }).version
      if (dirname(dir) === dir) return '?'
    }
  }
}

/** Window sizes for one op, shortened under `--quick`. */
interface Windows {
  warmup: number
  iters: number
  runs: number
  per: number
}

function windowsOf(spec: OpSpec<string>): Windows {
  const warmup = QUICK ? Math.min(50, spec.warmup ?? 2_000) : (spec.warmup ?? 2_000)
  const iters = QUICK ? Math.min(200, spec.iters ?? 20_000) : (spec.iters ?? 20_000)
  const runs = QUICK ? Math.min(3, spec.runs ?? 11) : (spec.runs ?? 11)
  return { warmup, iters, runs, per: iters * (spec.divide ?? 1) }
}

async function measureAsync({ warmup, iters, runs, per }: Windows, fn: ArmFn): Promise<number[]> {
  const samples: number[] = []
  const after = fn.afterWindow
  for (let i = 0; i < warmup; i++) await fn()
  after?.(warmup, 'the warmup')
  for (let r = 0; r < runs; r++) {
    const t0 = now()
    for (let i = 0; i < iters; i++) await fn()
    samples.push((now() - t0) / per)
    after?.(iters, `timed window ${r + 1}`)
  }
  return samples
}

function measureSync({ warmup, iters, runs, per }: Windows, fn: ArmFn): number[] {
  const samples: number[] = []
  const after = fn.afterWindow
  const f = fn as () => void
  for (let i = 0; i < warmup; i++) f()
  after?.(warmup, 'the warmup')
  for (let r = 0; r < runs; r++) {
    const t0 = now()
    for (let i = 0; i < iters; i++) f()
    samples.push((now() - t0) / per)
    after?.(iters, `timed window ${r + 1}`)
  }
  return samples
}

async function measure(spec: OpSpec<string>, fn: ArmFn): Promise<number[]> {
  const windows = windowsOf(spec)
  return spec.async ? measureAsync(windows, fn) : measureSync(windows, fn)
}

/**
 * A bench is re-launched once with NODE_ENV=production and the marker below. If it still sees a non-production NODE_ENV after that
 * (a bundle that folded `process.env.NODE_ENV` to "development"), launching again would recurse forever: throw instead.
 */
export function assertNotRespawned(env: Record<string, string | undefined>): void {
  if (env.PYREON_BENCH_RESPAWNED === '1') {
    throw new Error('[rivals-harness] NODE_ENV is not "production" after the respawn: the bundle folded process.env.NODE_ENV. Build the bench with NODE_ENV=production.')
  }
}

export async function runRivalBench<I extends string>(cfg: RivalBench<I>): Promise<void> {
  const file = cfg.file ?? (process.argv[1] as string)
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))

  // ── child: time ONE (op, arm) cell ───────────────────────────────────────
  if (args[0] === 'cell') {
    const [, op, arm] = args
    const spec = op ? cfg.ops[op] : undefined
    if (!spec || !arm) throw new Error(`[rivals-harness] unknown cell ${op} / ${arm}`)
    const fn = await spec.make(arm as I)
    const samples = await measure(spec as OpSpec<string>, fn)
    process.stdout.write(JSON.stringify({ samples, sink: String(cfg.sink()) }))
    process.exit(0)
  }

  // ── orchestrator ─────────────────────────────────────────────────────────
  if (process.env.NODE_ENV !== 'production') {
    assertNotRespawned(process.env)
    const r = run(
      [process.execPath, ...process.execArgv, file, ...process.argv.slice(2)],
      { ...process.env, NODE_ENV: 'production', PYREON_BENCH_RESPAWNED: '1' },
      true,
    )
    process.exit(r.exitCode)
  }

  const started = Date.now()
  console.log(`=== ${cfg.title} ===`)
  console.log(banner())
  console.log(
    `versions: ${cfg.arms
      .filter((a) => a.pkg)
      .map((a) => `${a.label} = ${a.pkg}@${versionOf(file, a.pkg as string)}`)
      .join(' · ')}`,
  )
  console.log(
    `${ROUNDS} round(s) × one fresh process per (op × arm), arm order rotated · median ${cfg.unit ?? 'ns/op'} [cluster-bootstrap CI95 over processes]${QUICK ? ' · --quick: TIMINGS MEANINGLESS' : ''}${ROUNDS < 3 && !QUICK ? ' · <3 rounds: CI cannot carry process variance' : ''}\n`,
  )

  await cfg.gate()
  console.log('✓ correctness gate passed\n')
  if (process.env.BENCH_GATE_ONLY === '1') return

  const opNames = Object.keys(cfg.ops)
  const clusters: Record<string, Partial<Record<I, number[][]>>> = {}
  for (const op of opNames) clusters[op] = {}

  for (let round = 0; round < ROUNDS; round++) {
    opNames.forEach((op, opIndex) => {
      const spec = cfg.ops[op] as OpSpec<I>
      const arms = cfg.arms.filter((a) => !spec.skip?.[a.id]).map((a) => a.id)
      const k = (round + opIndex) % arms.length
      const order = [...arms.slice(k), ...arms.slice(0, k)]
      for (const arm of order) {
        const proc = run(
          [process.execPath, ...process.execArgv, file, 'cell', op, arm, ...(QUICK ? ['--quick'] : [])],
          { ...process.env, NODE_ENV: 'production' },
          false,
        )
        if (proc.exitCode !== 0) {
          throw new Error(`[rivals-harness] child failed (op "${op}", arm "${arm}"):\n${proc.stderr}`)
        }
        const out = JSON.parse(proc.stdout) as { samples: number[] }
        const list = (clusters[op]![arm] ??= [])
        list.push(out.samples)
      }
    })
  }

  const label = (id: I): string => cfg.arms.find((a) => a.id === id)?.label ?? id
  const summary: string[] = []
  for (const op of opNames) {
    const spec = cfg.ops[op] as OpSpec<I>
    const cells = new Map<I, Cell>()
    for (const a of cfg.arms) {
      const cl = clusters[op]![a.id]
      if (!cl) continue
      cells.set(a.id, {
        median: medianOf(cl.flat()),
        ci: clusterBootstrapCI95(cl, { resamples: 1500 }),
        processes: cl.length,
      })
    }
    const p = cells.get(cfg.pyreon)
    console.log(`── ${op}${spec.note ? `\n   ${spec.note}` : ''}`)
    const sorted = [...cells.entries()].sort((x, y) => x[1].median - y[1].median)
    for (const [id, c] of sorted) {
      const arm = cfg.arms.find((a) => a.id === id)
      const floor = arm?.ranking === false ? ' (floor, non-ranking)' : ''
      let rel = ''
      if (p && id !== cfg.pyreon) {
        const r = c.median / p.median
        rel = disjoint(p, c)
          ? r >= 1
            ? `Pyreon ${r.toFixed(2)}× faster`
            : `Pyreon ${(1 / r).toFixed(2)}× SLOWER`
          : `🤝 tie (${r.toFixed(2)}×)`
      }
      console.log(`   ${(label(id) + floor).padEnd(34)} ${fmtCell(c).padStart(26)}  ${rel}`)
    }
    for (const [id, why] of Object.entries(spec.skip ?? {}) as [I, string][]) {
      console.log(`   ${label(id).padEnd(34)} ${'skipped'.padStart(26)}  ${why}`)
    }
    const isRanking = (id: I): boolean => cfg.arms.find((a) => a.id === id)?.ranking !== false
    const judged = judgeOp(cfg.pyreon, cells, isRanking)
    const line = (j: Judged<I>): string =>
      `${j.verdict} · ratio ${j.ratio.toFixed(2)}× · CI-disjoint ${j.disjoint ? 'yes' : 'no'}`
    if (p && judged.ranking) {
      console.log(`   verdict vs best rival (${label(judged.ranking.id)}): ${line(judged.ranking)}`)
    }
    if (p && judged.all) {
      const kind = isRanking(judged.all.id) ? '' : ', non-ranking'
      console.log(`   verdict vs best of all arms (${label(judged.all.id)}${kind}): ${line(judged.all)}`)
    }
    console.log('')
    if (p && (judged.ranking || judged.all)) {
      const r = judged.ranking
      const a = judged.all
      summary.push(
        `| ${op} | ${fmtCell(p)} | ${r ? label(r.id) : '—'} | ${r ? fmtCell(r.cell) : '—'} | ${r ? `${r.ratio.toFixed(2)}×` : '—'} | ${r ? (r.disjoint ? 'yes' : 'no') : '—'} | ${a ? `${label(a.id)} ${a.ratio.toFixed(2)}×` : '—'} | ${judged.summary} |`,
      )
    }
  }

  console.log(`summary (${cfg.unit ?? 'ns/op'}; ratio = best rival ÷ Pyreon, > 1 = Pyreon faster)`)
  console.log('| op | Pyreon | best rival | rival | ratio | CI-disjoint | best of all arms | verdict |')
  console.log('| --- | ---: | --- | ---: | ---: | :---: | --- | --- |')
  for (const line of summary) console.log(line)
  for (const f of cfg.footnotes ?? []) console.log(`\n${f}`)
  console.log(
    `\nwall ${((Date.now() - started) / 1000).toFixed(1)} s · loadavg at end ${loadavg()
      .map((l) => l.toFixed(2))
      .join(' ')}`,
  )
}
