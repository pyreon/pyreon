/**
 * Compiler benchmark — measures the real Vite 8 transform pipeline.
 *
 * In Vite 8, the actual flow for a .tsx file is:
 *   1. Pyreon plugin (enforce: "pre") — reactive wrapping + static hoisting
 *   2. OXC (Vite built-in)           — JSX → jsx() function calls
 *
 * This benchmark measures:
 *   - OXC only            — baseline (what React/Preact pay on Vite 8)
 *   - Pyreon + OXC        — full pipeline (what Pyreon pays on Vite 8)
 *   - Pyreon overhead     — the extra cost of reactive analysis
 *
 * Also prints other bundler transforms for reference:
 *   - esbuild  — Go-based (Vite 5, tsup)
 *   - SWC      — Rust-based (Next.js, Turbopack)
 *   - Babel    — JS-based, @babel/plugin-transform-react-jsx only (NOT
 *                babel-preset-solid, whose dom-expressions pass costs more)
 *
 * WHAT THIS IS, AND IS NOT. The rows answer one question: what does Pyreon's
 * reactive pass cost on top of a plain JSX transform? They are NOT a ranking of
 * compilers. None of the reference transforms does a reactive analysis, and no
 * reactive-compiler peer is measured here (babel-preset-solid, the Svelte and
 * Vue compilers, React Compiler). "Pyreon is faster than X" is not a claim this
 * file can support for any X.
 *
 * Two things the reference rows got wrong until the 2026-12 fairness audit, and
 * what holds them now:
 *   - SWC had no `jsc.target`, so it also lowered the code to its default
 *     ES5-era target (arrow functions, optional chaining, async and spread all
 *     rewritten through helpers) while OXC and Pyreon emit ESNext. The target
 *     is `esnext` now, and `assertLikeForLike()` fails the run if any
 *     reference transform's output lost an arrow function or an optional chain.
 *   - esbuild's `transformSync` hands every call to its Go service over a
 *     synchronous channel. That fixed cost is per CALL, not per byte, and a
 *     bundler pays it once per build, not once per file. The row is printed
 *     three ways: raw, the empty-input floor measured in the same loop shape
 *     (the channel plus esbuild's fixed per-call setup), and raw minus floor.
 *     Raw minus floor is the figure to read beside the in-process transforms;
 *     it slightly UNDERSTATES esbuild's work, because the floor also contains a
 *     little real setup. The async API is not used: its batches run on several
 *     cores, which is no more comparable to a single-threaded loop.
 *
 * Still open: one 2 s window per cell, no confidence interval, fixed order.
 * Treat every figure as an order of magnitude.
 *
 * Usage: bun scripts/bench/core/compiler.ts
 *        BENCH_QUICK=1 shortens each window to 150 ms (a smoke run, not a result).
 */

import * as babel from '@babel/core'
import babelJsx from '@babel/plugin-transform-react-jsx'
import { transformSync as swcTransform } from '@swc/core'
import * as esbuild from 'esbuild'
import { transformJSX } from '../../../packages/core/compiler/src/index'

// NODE_ENV self-re-exec guard: `bun run bench:X` does not set production, and
// Pyreon's dev gates (devtools registry, warnings) would otherwise be measured.
// Static imports above this line still evaluate in the parent, but the parent
// does no timed work — the prod-env child does.
if (process.env.NODE_ENV !== 'production') {
  const child = Bun.spawnSync(['bun', import.meta.path, ...process.argv.slice(2)], {
    env: { ...process.env, NODE_ENV: 'production' },
    stdio: ['inherit', 'inherit', 'inherit'],
  })
  process.exit(child.exitCode ?? 0)
}

// oxc-transform uses CJS exports
const oxc = require('oxc-transform') as {
  transformSync: (
    filename: string,
    code: string,
    opts: { jsx: { runtime: string; importSource: string } },
  ) => { code: string }
}

// ─── Benchmark harness ───────────────────────────────────────────────────────

interface BenchResult {
  label: string
  opsPerSec: number
  avgNs: number
  /** Printed instead of the two numbers when the row has no usable figure. */
  unresolved?: string
}

const WINDOW_MS = process.env.BENCH_QUICK ? 150 : 2000

function bench(label: string, fn: () => void, durationMs = WINDOW_MS): BenchResult {
  for (let i = 0; i < 100; i++) fn()
  let ops = 0
  const start = performance.now()
  const end = start + durationMs
  while (performance.now() < end) {
    fn()
    ops++
  }
  const elapsed = performance.now() - start
  return {
    label,
    opsPerSec: Math.round((ops / elapsed) * 1000),
    avgNs: Math.round((elapsed / ops) * 1_000_000),
  }
}

function printTable(title: string, results: BenchResult[]) {
  console.log(`\n── ${title} ${'─'.repeat(Math.max(0, 72 - title.length - 4))}`)
  console.log(`${'transform'.padEnd(36)}${'ops/sec'.padStart(14)}${'avg ns/op'.padStart(14)}`)
  console.log('-'.repeat(64))
  for (const r of results) {
    if (r.unresolved) {
      console.log(`${r.label.padEnd(36)}${r.unresolved.padStart(28)}`)
      continue
    }
    console.log(
      `${r.label.padEnd(36)}${r.opsPerSec.toLocaleString().padStart(14)}${r.avgNs.toLocaleString().padStart(14)}`,
    )
  }
}

// ─── Test inputs ─────────────────────────────────────────────────────────────

/** Minimal component — single element with text */
const SMALL = `
import { signal } from "@pyreon/reactivity"

const count = signal(0)

function Counter() {
  return <div class="counter">{count()}</div>
}
`

/** Medium component — conditional rendering, event handlers, multiple elements */
const MEDIUM = `
import { signal } from "@pyreon/reactivity"

const items = signal([])
const filter = signal("all")

function TodoList() {
  return (
    <div class="todo-app">
      <header>
        <h1>Todos</h1>
        <input
          type="text"
          placeholder="What needs to be done?"
          onKeyDown={(e) => {
            if (e.key === "Enter") addTodo(e.target.value)
          }}
        />
      </header>
      <section class="main">
        <ul class="todo-list">
          {items().map((item) => (
            <li class={item.done ? "completed" : ""}>
              <input
                type="checkbox"
                checked={item.done}
                onChange={() => toggleTodo(item.id)}
              />
              <span>{item.text}</span>
              <button onClick={() => removeTodo(item.id)}>x</button>
            </li>
          ))}
        </ul>
      </section>
      <footer>
        <span>{items().filter((i) => !i.done).length} items left</span>
        <div class="filters">
          <button onClick={() => filter.set("all")}>All</button>
          <button onClick={() => filter.set("active")}>Active</button>
          <button onClick={() => filter.set("done")}>Done</button>
        </div>
      </footer>
    </div>
  )
}
`

/** Large component — deeply nested, many elements and expressions */
function generateLarge(rows: number): string {
  const lines = [
    `import { signal } from "@pyreon/reactivity"`,
    `const data = signal([])`,
    `function DataGrid() {`,
    `  return (`,
    `    <div class="grid">`,
    `      <table>`,
    `        <thead><tr><th>ID</th><th>Name</th><th>Value</th><th>Actions</th></tr></thead>`,
    `        <tbody>`,
  ]
  for (let i = 0; i < rows; i++) {
    lines.push(`          <tr class={data()[${i}]?.selected ? "selected" : ""}>`)
    lines.push(`            <td>{data()[${i}]?.id}</td>`)
    lines.push(`            <td>{data()[${i}]?.name}</td>`)
    lines.push(`            <td>{data()[${i}]?.value.toFixed(2)}</td>`)
    lines.push(`            <td><button onClick={() => select(${i})}>Select</button></td>`)
    lines.push(`          </tr>`)
  }
  lines.push(`        </tbody>`)
  lines.push(`      </table>`)
  lines.push(`    </div>`)
  lines.push(`  )`)
  lines.push(`}`)
  return lines.join('\n')
}

const LARGE_10 = generateLarge(10)
const LARGE_50 = generateLarge(50)
const LARGE_100 = generateLarge(100)

// ─── Transform configs ──────────────────────────────────────────────────────

const BABEL_OPTS: babel.InputOptions = {
  plugins: [[babelJsx, { runtime: 'automatic', importSource: '@pyreon/core' }]],
  parserOpts: { plugins: ['jsx', 'typescript'] },
  filename: 'bench.tsx',
  configFile: false,
  babelrc: false,
}

const SWC_OPTS = {
  jsc: {
    // Without a target SWC lowers to its default (ES5-era) output: a second,
    // larger job the other transforms are not asked to do.
    target: 'esnext' as const,
    parser: { syntax: 'typescript' as const, tsx: true },
    transform: { react: { runtime: 'automatic' as const, importSource: '@pyreon/core' } },
  },
  filename: 'bench.tsx',
}

const OXC_OPTS = { jsx: { runtime: 'automatic', importSource: '@pyreon/core' } }

// ─── Transform functions ─────────────────────────────────────────────────────

function pyreonReactivePass(code: string): string {
  return transformJSX(code, 'bench.tsx').code
}

function oxcJsxPass(code: string): string {
  return oxc.transformSync('bench.tsx', code, OXC_OPTS).code
}

// ─── Benchmarks ──────────────────────────────────────────────────────────────

function benchVitePipeline(code: string): BenchResult[] {
  const results: BenchResult[] = []

  // What React/Preact pay on Vite 8 — just OXC
  results.push(bench('OXC only (React on Vite 8)', () => oxcJsxPass(code)))

  // What Pyreon pays — reactive pass then OXC
  results.push(
    bench('Pyreon + OXC (Pyreon on Vite 8)', () => {
      const reactiveCode = pyreonReactivePass(code)
      oxcJsxPass(reactiveCode)
    }),
  )

  // Just the reactive pass (to show the overhead)
  results.push(bench('  └─ Pyreon reactive pass only', () => pyreonReactivePass(code)))

  return results
}

const ESBUILD_OPTS = { loader: 'tsx', jsx: 'automatic', jsxImportSource: '@pyreon/core' } as const

function esbuildPass(code: string): string {
  return esbuild.transformSync(code, ESBUILD_OPTS).code
}

function swcPass(code: string): string {
  return swcTransform(code, SWC_OPTS).code
}

function babelPass(code: string): string {
  return babel.transformSync(code, BABEL_OPTS)?.code ?? ''
}

/**
 * Every reference transform must do the JSX transform and nothing else. The
 * probe uses syntax a downlevelling target rewrites; a transform whose output
 * lost it is doing extra work and its row would not be like for like.
 */
function assertLikeForLike(): void {
  const probe = 'const f = async (x) => <div class={x?.a ?? "b"}>{[...x].map((y) => <i>{y}</i>)}</div>'
  const arms: [string, (code: string) => string][] = [
    ['OXC', oxcJsxPass],
    ['esbuild', esbuildPass],
    ['SWC', swcPass],
    ['Babel', babelPass],
  ]
  for (const [name, run] of arms) {
    const out = run(probe)
    const lost = [
      ['an arrow function', '=>'],
      ['optional chaining', '?.'],
      ['nullish coalescing', '??'],
      ['array spread', '...'],
      ['the async keyword', 'async'],
    ].filter(([, token]) => !out.includes(token as string))
    if (lost.length > 0) {
      throw new Error(
        `[like-for-like] ${name} rewrote ${lost.map(([what]) => what).join(', ')} in the probe: it is lowering the code to an older target, which the other transforms are not asked to do. Set its target to esnext.`,
      )
    }
    if (out.includes('<div')) throw new Error(`[like-for-like] ${name} left JSX in its output`)
  }
  console.log('✓ like-for-like gate passed — OXC, esbuild, SWC and Babel transform JSX and keep ESNext syntax')
}

/** esbuild's fixed cost per `transformSync` call: the sync channel to its Go service, plus per-call setup. */
function esbuildFloor(): BenchResult {
  return bench('  └─ empty-input floor (per call)', () => esbuildPass(''))
}

function minus(label: string, raw: BenchResult, floor: BenchResult): BenchResult {
  const avgNs = raw.avgNs - floor.avgNs
  // The floor is a separate window, so on a busy machine it can come out at or
  // above the raw figure. A difference under a tenth of the floor is the two
  // windows' noise, not esbuild's transform time: print no number for it.
  if (avgNs < floor.avgNs / 10) return { label, avgNs: 0, opsPerSec: 0, unresolved: 'below the floor noise' }
  return { label, avgNs, opsPerSec: Math.round(1e9 / avgNs) }
}

function benchAlternatives(code: string): BenchResult[] {
  const raw = bench('esbuild, raw transformSync', () => esbuildPass(code))
  const floor = esbuildFloor()
  return [
    raw,
    floor,
    minus('  └─ esbuild minus the floor', raw, floor),
    bench('SWC (target esnext)', () => swcPass(code)),
    bench('Babel react-jsx (not babel-preset-solid)', () => babelPass(code)),
  ]
}

// ─── Input stats ─────────────────────────────────────────────────────────────

function printStats() {
  console.log('\n── Input Sizes ────────────────────────────────────────────────────')
  const inputs = [
    ['small', SMALL],
    ['medium (todo)', MEDIUM],
    ['large (10 rows)', LARGE_10],
    ['large (50 rows)', LARGE_50],
    ['large (100 rows)', LARGE_100],
  ] as const
  console.log(`${'input'.padEnd(24)}${'lines'.padStart(8)}${'bytes'.padStart(10)}`)
  console.log('-'.repeat(42))
  for (const [name, code] of inputs) {
    const lines = code.split('\n').length
    const bytes = new TextEncoder().encode(code).length
    console.log(
      `${name.padEnd(24)}${lines.toString().padStart(8)}${bytes.toLocaleString().padStart(10)}`,
    )
  }
}

// ─── Run ─────────────────────────────────────────────────────────────────────

assertLikeForLike()
console.log()
console.log('Compiler Benchmark — Vite 8 Pipeline')
console.log(`${'='.repeat(72)}`)
console.log()
console.log('Pipeline: Pyreon plugin (enforce: pre) → OXC (Vite built-in)')
console.log('React/Preact on Vite 8 = OXC only (no reactive pass)')
console.log('Pyreon on Vite 8 = Pyreon reactive pass + OXC JSX transform')

printStats()

const sizes = [
  ['Small (1 element)', SMALL],
  ['Medium (todo app)', MEDIUM],
  ['Large (10 rows)', LARGE_10],
  ['Large (50 rows)', LARGE_50],
  ['Large (100 rows)', LARGE_100],
] as const

// Vite 8 pipeline comparison
console.log('\n\n▸ Vite 8 Pipeline (Pyreon vs React/Preact)')
console.log('─'.repeat(72))
for (const [label, code] of sizes) {
  printTable(label, benchVitePipeline(code))
}

// Other bundler transforms for reference
console.log('\n\n▸ Other Bundler Transforms (reference, not a ranking: none does a reactive pass)')
console.log('  esbuild is shown raw, as its per-call floor, and as raw minus the floor; read the last beside the in-process rows.')
console.log('─'.repeat(72))
for (const [label, code] of sizes) {
  printTable(label, benchAlternatives(code))
}

console.log()
