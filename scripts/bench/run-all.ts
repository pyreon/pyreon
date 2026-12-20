/**
 * Unified benchmark runner — runs all core benchmarks (excluding dom.ts which
 * needs Playwright/browser) and outputs structured JSON.
 *
 * Each benchmark file is executed as a subprocess. Pyreon-only results are
 * extracted from stdout. The runner captures representative metrics for each
 * benchmark category and normalizes them into a consistent format.
 *
 * Usage: bun scripts/bench/run-all.ts
 * Output: JSON to stdout (pipe to file for CI)
 */

import { execFileSync, execSync } from 'node:child_process'
import { cpus, loadavg } from 'node:os'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '../..')

interface BenchMetric {
  mean: number
  unit: string
}

interface BenchOutput {
  timestamp: string
  commit: string
  /** Runtime + machine the numbers were measured on — without these, two runs are not comparable. */
  machine: { engine: string; cpu: string; cores: number; loadBefore: number[]; loadAfter: number[] }
  results: Record<string, BenchMetric>
}

function getCommitHash(): string {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf-8' }).trim()
  } catch {
    return 'unknown'
  }
}

/**
 * Run a benchmark script and return its stdout.
 */
const LOAD_BEFORE = loadavg()

/** A bench that could not run — recorded by name so the run FAILS instead of quietly omitting rows. */
const failed: string[] = []

function runBench(scriptPath: string, args: string[] = [], timeoutMs = 120_000): string {
  const fullPath = resolve(ROOT, scriptPath)
  try {
    // `execFileSync`, not a shell string: the path is absolute and built from
    // the repo root, so interpolating it into a command line hands the shell
    // whatever a directory name happens to contain (CodeQL js/shell-command-…).
    // Passing argv directly also removes the quoting question entirely.
    return execFileSync('bun', [fullPath, ...args], {
      cwd: ROOT,
      encoding: 'utf-8',
      timeout: timeoutMs,
      env: { ...process.env, NODE_ENV: 'production' },
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[bench] Failed to run ${scriptPath}: ${msg}`)
    failed.push(scriptPath)
    return ''
  }
}

// ─── Parsers ────────────────────────────────────────────────────────────────

/**
 * Parse ops/sec from a line like:
 *   "Pyreon signal create+read+write     2,500,000         400"
 * Returns { label, opsPerSec, avgNs }
 */
function parseOpsLine(line: string): { label: string; opsPerSec: number; avgNs: number } | null {
  // Match lines with at least two number columns (ops/sec and avg ns/op)
  const match = line.match(/^(.+?)\s{2,}([\d,]+)\s+([\d,]+)\s*$/)
  if (!match) return null
  const [, labelRaw, opsRaw, avgRaw] = match
  if (!labelRaw || !opsRaw || !avgRaw) return null
  const opsPerSec = Number(opsRaw.replace(/,/g, ''))
  const avgNs = Number(avgRaw.replace(/,/g, ''))
  if (Number.isNaN(opsPerSec) || Number.isNaN(avgNs)) return null
  return { label: labelRaw.trim(), opsPerSec, avgNs }
}

/**
 * Parse renders/sec lines from SSR benchmark:
 *   "empty                        12,000       0.083         2,500"
 */
function parseSSRLine(
  line: string,
): { label: string; rendersPerSec: number; avgMs: number } | null {
  const match = line.match(/^(.+?)\s{2,}([\d,]+)\s+([\d.]+)\s+([\d,]+)\s*$/)
  if (!match) return null
  const [, labelRaw, rendersRaw, avgRaw] = match
  if (!labelRaw || !rendersRaw || !avgRaw) return null
  const rendersPerSec = Number(rendersRaw.replace(/,/g, ''))
  const avgMs = Number(avgRaw)
  if (Number.isNaN(rendersPerSec) || Number.isNaN(avgMs)) return null
  return { label: labelRaw.trim(), rendersPerSec, avgMs }
}

// ─── Extractors ─────────────────────────────────────────────────────────────

function extractReactivity(output: string, results: Record<string, BenchMetric>): void {
  const lines = output.split('\n')
  for (const line of lines) {
    const parsed = parseOpsLine(line)
    // `Pyreon-bundled …` rows are the NODE_ENV-folded variant; keep the key space
    // to the plain `Pyreon …` rows it has always recorded.
    if (!parsed || !/^Pyreon\s/.test(parsed.label)) continue

    const key = parsed.label
      .replace(/^Pyreon\s+/, '')
      .toLowerCase()
      .replace(/\s+/g, '-')

    results[`reactivity/${key}`] = {
      mean: parsed.avgNs / 1_000_000, // ns to ms
      unit: 'ms',
    }
  }
}

function extractCompiler(output: string, results: Record<string, BenchMetric>): void {
  // The compiler bench runs on rivals-harness; its summary table rows are
  // `| <input> | <Pyreon + OXC median> [lo–hi] | ...` in ns per file.
  for (const line of output.split('\n')) {
    const row = line.match(/^\|\s*((?:Small|Medium|Large)[^|]*?)\s*\|\s*([\d.]+)(k?)\s*\[/)
    if (!row) continue
    const ns = Number(row[2]) * (row[3] === 'k' ? 1000 : 1)
    if (!(ns > 0)) continue
    const key = row[1]!.toLowerCase().replace(/[()]/g, '').trim().replace(/\s+/g, '-')
    results[`compiler/pyreon-oxc-${key}`] = { mean: ns / 1_000_000, unit: 'ms' }
  }
}

function extractRouter(output: string, results: Record<string, BenchMetric>): void {
  // Router outputs a table per route-table size. Extract Pyreon column averages.
  const lines = output.split('\n')
  let currentSize = ''

  for (const line of lines) {
    const sizeMatch = line.match(/Route table: (\d+) routes/)
    if (sizeMatch) {
      const [, size] = sizeMatch
      if (!size) continue
      currentSize = size
      continue
    }

    // Average line: "  average           1,234,567  ..."
    if (line.trim().startsWith('average') && currentSize) {
      // The first number after "average" is Pyreon's ops/sec
      const nums = line.match(/[\d,]+/g)
      if (nums?.[0]) {
        const pyreonOps = Number(nums[0].replace(/,/g, ''))
        results[`router/match-${currentSize}-routes`] = {
          mean: pyreonOps > 0 ? 1_000_000 / pyreonOps : 0, // convert ops/sec to us per op, store as ms
          unit: 'ms',
        }
      }
    }
  }
}

function extractSSR(output: string, results: Record<string, BenchMetric>): void {
  const lines = output.split('\n')
  for (const line of lines) {
    const parsed = parseSSRLine(line)
    if (!parsed) continue

    const key = parsed.label.toLowerCase().replace(/[()]/g, '').replace(/\s+/g, '-')

    results[`ssr/${key}`] = {
      mean: parsed.avgMs,
      unit: 'ms',
    }
  }
}

function extractHead(output: string, results: Record<string, BenchMetric>): void {
  const lines = output.split('\n')
  for (const line of lines) {
    const parsed = parseOpsLine(line)
    // `Pyreon-bundled …` rows are the NODE_ENV-folded variant; keep the key space
    // to the plain `Pyreon …` rows it has always recorded.
    if (!parsed || !/^Pyreon\s/.test(parsed.label)) continue

    const key = parsed.label
      .replace(/^Pyreon\s+/, '')
      .toLowerCase()
      .replace(/[()]/g, '')
      .replace(/\s+/g, '-')

    results[`head/${key}`] = {
      mean: parsed.avgNs / 1_000_000,
      unit: 'ms',
    }
  }
}

function extractServer(output: string, results: Record<string, BenchMetric>): void {
  const lines = output.split('\n')
  for (const line of lines) {
    // Sync benchmarks (template, scripts)
    const syncParsed = parseOpsLine(line)
    if (syncParsed) {
      const key = syncParsed.label.toLowerCase().replace(/[()]/g, '').replace(/\s+/g, '-')
      results[`server/${key}`] = {
        mean: syncParsed.avgNs / 1_000_000,
        unit: 'ms',
      }
      continue
    }

    // Handler throughput lines: "simple (1 route)       5,000         0.200"
    const handlerMatch = line.match(/^(.+?)\s{2,}([\d,]+)\s+([\d.]+)\s*$/)
    if (handlerMatch) {
      const [, labelRaw, , avgRaw] = handlerMatch
      if (!labelRaw || !avgRaw) continue
      const label = labelRaw.trim()
      const avgMs = Number(avgRaw)
      if (!Number.isNaN(avgMs) && (label.includes('route') || label.includes('deep'))) {
        const key = label.toLowerCase().replace(/[()]/g, '').replace(/\s+/g, '-')
        results[`server/handler-${key}`] = {
          mean: avgMs,
          unit: 'ms',
        }
      }
    }
  }
}

/** Parse a `375.0K` / `36.39M` / `3.9K` ops value into a plain number. */
function parseOpsValue(raw: string): number {
  const m = raw.match(/^([\d.]+)([KM]?)$/)
  if (!m) return NaN
  const n = Number(m[1])
  if (Number.isNaN(n)) return NaN
  return m[2] === 'M' ? n * 1_000_000 : m[2] === 'K' ? n * 1_000 : n
}

function extractStyler(output: string, results: Record<string, BenchMetric>): void {
  // The styler engine bench runs on rivals-harness and prints a summary table:
  // `| <op> | <Pyreon median> [lo–hi] | ...` in ns per rule (per page for SSR collect).
  // Extract the Pyreon median per op and store it as ops/s.
  const sections: [string, string][] = [
    ['Cold insert', 'cold-insert'],
    ['Warm dedup', 'warm-dedup'],
    ['Dynamic resolve', 'dynamic-resolve'],
    ['SSR collect', 'ssr-collect'],
  ]
  for (const line of output.split('\n')) {
    const row = line.match(/^\|\s*([^|]+?)\s*\|\s*([\d.]+)(k?)\s*\[/)
    if (!row) continue
    const section = sections.find(([prefix]) => row[1]!.startsWith(prefix))?.[1]
    if (!section) continue
    const ns = Number(row[2]) * (row[3] === 'k' ? 1000 : 1)
    if (!(ns > 0)) continue
    results[`styler/${section}`] = { mean: 1e9 / ns, unit: 'ops/s' }
  }
}

function extractUnistyle(output: string, results: Record<string, BenchMetric>): void {
  // The unistyle responsive-resolution bench prints `    <label>  <ops> ops/s`
  // rows. Capture the headline hot-path rows by label.
  const labels: Record<string, string> = {
    'styles() flat': 'styles-flat',
    scalar: 'resolve-scalar',
    'mobile-first array': 'resolve-array',
    'breakpoint object': 'resolve-object',
    'cache hit': 'cache-hit',
    'delta pass': 'delta-optimize',
  }
  for (const line of output.split('\n')) {
    const row = line.match(/^\s+(.+?)\s{2,}([\d.]+[KM]?)\s+ops\/s/)
    if (!row) continue
    const key = labels[row[1]!.trim()]
    if (!key) continue
    const ops = parseOpsValue(row[2]!)
    if (Number.isNaN(ops)) continue
    results[`unistyle/${key}`] = { mean: ops, unit: 'ops/s' }
  }
}

// ─── Main ───────────────────────────────────────────────────────────────────

const results: Record<string, BenchMetric> = {}

const benchmarks = [
  {
    script: 'scripts/bench/core/reactivity.ts',
    extractor: extractReactivity,
    name: 'reactivity',
    // Full protocol is one process per cell × 6 processes; the aggregate run
    // takes two (`--quick`), so its CIs are provisional.
    args: ['--quick'],
    timeoutMs: 300_000,
  },
  {
    script: 'scripts/bench/core/compiler.ts',
    extractor: extractCompiler,
    name: 'compiler',
    // rivals-harness, one round in the aggregate run (11 arms × 5 inputs = 55 processes); the full protocol is
    // `bun run bench:compiler` (5 rounds).
    args: ['--rounds=1'],
    timeoutMs: 420_000,
  },
  {
    script: 'scripts/bench/core/router.ts',
    extractor: extractRouter,
    name: 'router',
    // The router bench's FULL protocol is process-isolated per cell and
    // documented at ~6-9 minutes, so it never fit the shared 120s budget:
    // every main run's Benchmark job hit `spawnSync /bin/sh ETIMEDOUT` here
    // and silently shipped an artefact with no router rows. The aggregate
    // run takes `--quick` (one process per cell, fewer windows) with a
    // budget sized for a contended two-core runner; the full protocol is
    // the manual `bun run bench:router`.
    args: ['--quick'],
    timeoutMs: 420_000,
  },
  {
    script: 'scripts/bench/core/runtime-server.ts',
    extractor: extractSSR,
    name: 'runtime-server',
  },
  { script: 'scripts/bench/core/head.ts', extractor: extractHead, name: 'head' },
  { script: 'scripts/bench/core/server.ts', extractor: extractServer, name: 'server' },
  {
    script: 'scripts/bench/core/styler.ts',
    extractor: extractStyler,
    name: 'styler',
    // rivals-harness: one process per (op × arm × round), 4 ops × 3 arms × 5 rounds.
    timeoutMs: 300_000,
  },
  { script: 'scripts/bench/core/unistyle.ts', extractor: extractUnistyle, name: 'unistyle' },
]

for (const { script, extractor, name, args, timeoutMs } of benchmarks as {
  script: string
  extractor: (output: string, results: Record<string, BenchMetric>) => void
  name: string
  args?: string[]
  timeoutMs?: number
}[]) {
  console.error(`[bench] Running ${name}...`)
  const output = runBench(script, args, timeoutMs)
  if (output) {
    extractor(output, results)
    console.error(`[bench] ${name} done — ${Object.keys(results).length} metrics total`)
  }
}

const output: BenchOutput = {
  timestamp: new Date().toISOString(),
  commit: getCommitHash(),
  machine: {
    // Every bench runs under bun (JavaScriptCore). V8 (browsers, Node) can rank
    // micro-ops differently — see scripts/bench/core/reactivity.ts --runtime node.
    engine: `bun ${execFileSync('bun', ['--version'], { encoding: 'utf-8' }).trim()} (JavaScriptCore)`,
    cpu: cpus()[0]?.model ?? 'unknown',
    cores: cpus().length,
    loadBefore: LOAD_BEFORE,
    loadAfter: loadavg(),
  },
  results,
}

// Output JSON to stdout (stderr was used for progress)
console.log(JSON.stringify(output, null, 2))

// A bench that did not run is an UNMEASURED row, not a missing one: the
// artefact above is still written (every row that ran is real), but the
// run says which benches are absent and exits non-zero — the same contract
// bundle-size.ts adopted after four packages printed as 0 B.
if (failed.length > 0) {
  console.error(`[bench] ${failed.length} bench(es) did not run and are ABSENT from the output: ${failed.join(', ')}`)
  process.exit(1)
}
