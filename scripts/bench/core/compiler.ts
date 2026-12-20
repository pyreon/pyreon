/**
 * Compiler benchmark — what Pyreon's JSX compile costs, beside plain JSX
 * transforms and beside the other REACTIVE compilers, each on the same
 * component written in its own dialect.
 *
 * Arms (installed versions printed at run time):
 *   - Pyreon + OXC          — the Vite 8 pipeline: Pyreon's reactive pass
 *                             (native Rust backend), then OXC's JSX transform.
 *                             The ranked Pyreon arm.
 *   - Pyreon pass only      — diagnostic, non-ranking.
 *   REACTIVE PEERS (ranking): each compiles a component that renders the same
 *   DOM with the same reactive bindings, WRITTEN IN ITS OWN DIALECT:
 *   - Solid                 — babel-preset-solid (dom-expressions), `<For>`,
 *                             `createSignal`. Babel, so JavaScript, against
 *                             Pyreon's Rust backend.
 *   - Svelte 5              — `svelte/compiler` `compile`, client output,
 *                             runes (`$state`), `{#each}`. Whole-file compile.
 *   - Vue                   — `@vue/compiler-sfc` `compileTemplate`: the
 *                             TEMPLATE only (`v-for`, `:class`, `@click`); the
 *                             script part is plain JS and is not compiled.
 *   - React Compiler        — babel-plugin-react-compiler, then
 *                             @babel/plugin-transform-react-jsx, on a React
 *                             component (`useState`, `.map`).
 *   PLAIN JSX TRANSFORMS (non-ranking: none does a reactive analysis):
 *   - OXC only, SWC (target esnext), Babel react-jsx, esbuild `transformSync`
 *     and esbuild's empty-input floor (the per-call cost of its Go service
 *     channel; subtract it from the esbuild row to compare with the
 *     in-process transforms; that difference slightly UNDERSTATES esbuild's
 *     work).
 *
 * THE INPUTS DIFFER BY DIALECT. The reactive peers do not read Pyreon's JSX;
 * each reads its own source for the same component (counter, todo list,
 * N-row grid), so byte counts and syntax differ and a ratio says "this
 * compiler on this component in its dialect", not "same input, faster". The
 * sources are below; the gate checks that every output parses as JavaScript
 * and carries the component's markers (class names, bound expressions).
 *
 * Measurement: `scripts/bench/rivals-harness.ts` — one fresh process per
 * (input × arm × round), arm order rotated, 11 timed windows per process,
 * median + cluster-bootstrap CI95 over processes, the sink (output length)
 * written by every child. `--quick`: one round, short windows, a smoke run,
 * NOT a result. `--rounds=N` overrides the round count.
 *
 * NOT RUN FROM A FOLDED BUNDLE, on purpose. The hand-rolled benches run their
 * Pyreon arm from a production bundle (`scripts/bench/folded.ts`) so dev gates
 * do not read `process.env.NODE_ENV` per call. That does not apply here: the
 * Pyreon arm is the compiler's native (Rust, napi-rs) backend, and its JS
 * wrapper (`transformJSX` in `packages/core/compiler/src/jsx.ts`) has no
 * `NODE_ENV` read on the call path (the only one, in `load-native.ts`, runs
 * once at load). Bundling would also move `import.meta.url`, so the loader
 * would miss the in-tree binary and time the JS fallback instead, a different
 * backend from the one users get. The banner prints which backend ran.
 *
 * Earlier fixes kept: SWC runs with `jsc.target: 'esnext'` (without it SWC also
 * downlevels to ES5, extra work the others are not asked to do), and the
 * like-for-like gate fails the run if a plain transform lowers ESNext syntax.
 *
 * Usage: bun scripts/bench/core/compiler.ts [--quick] [--rounds=N]
 */

import * as babel from '@babel/core'
import babelJsx from '@babel/plugin-transform-react-jsx'
import { transformSync as swcTransform } from '@swc/core'
import { compileTemplate } from '@vue/compiler-sfc'
import reactCompiler from 'babel-plugin-react-compiler'
import solidPreset from 'babel-preset-solid'
import * as esbuild from 'esbuild'
import { parseSync } from 'oxc-parser'
import { compile as svelteCompile } from 'svelte/compiler'
import { transformJSX } from '../../../packages/core/compiler/src/index'
import { loadNativeBinding } from '../../../packages/core/compiler/src/load-native'
import { runRivalBench, type Arm } from '../rivals-harness'

// oxc-transform uses CJS exports
const oxc = require('oxc-transform') as {
  transformSync: (
    filename: string,
    code: string,
    opts: { jsx: { runtime: string; importSource: string } },
  ) => { code: string }
}

// ─── Inputs: Pyreon dialect (also what the plain JSX transforms compile) ─────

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

// ─── Inputs: the same components in each reactive peer's dialect ─────────────

const SOLID_SMALL = `
import { createSignal } from "solid-js"

const [count] = createSignal(0)

function Counter() {
  return <div class="counter">{count()}</div>
}
`

const SOLID_MEDIUM = `
import { createSignal, For } from "solid-js"

const [items] = createSignal([])
const [filter, setFilter] = createSignal("all")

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
          <For each={items()}>
            {(item) => (
              <li class={item.done ? "completed" : ""}>
                <input type="checkbox" checked={item.done} onChange={() => toggleTodo(item.id)} />
                <span>{item.text}</span>
                <button onClick={() => removeTodo(item.id)}>x</button>
              </li>
            )}
          </For>
        </ul>
      </section>
      <footer>
        <span>{items().filter((i) => !i.done).length} items left</span>
        <div class="filters">
          <button onClick={() => setFilter("all")}>All</button>
          <button onClick={() => setFilter("active")}>Active</button>
          <button onClick={() => setFilter("done")}>Done</button>
        </div>
      </footer>
    </div>
  )
}
`

function solidLarge(rows: number): string {
  const lines = [
    `import { createSignal } from "solid-js"`,
    `const [data] = createSignal([])`,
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
  lines.push(`        </tbody>`, `      </table>`, `    </div>`, `  )`, `}`)
  return lines.join('\n')
}

const SVELTE_SMALL = `<script>
  let count = $state(0)
</script>

<div class="counter">{count}</div>
`

const SVELTE_MEDIUM = `<script>
  let items = $state([])
  let filter = $state("all")
</script>

<div class="todo-app">
  <header>
    <h1>Todos</h1>
    <input
      type="text"
      placeholder="What needs to be done?"
      onkeydown={(e) => {
        if (e.key === "Enter") addTodo(e.target.value)
      }}
    />
  </header>
  <section class="main">
    <ul class="todo-list">
      {#each items as item}
        <li class={item.done ? "completed" : ""}>
          <input type="checkbox" checked={item.done} onchange={() => toggleTodo(item.id)} />
          <span>{item.text}</span>
          <button onclick={() => removeTodo(item.id)}>x</button>
        </li>
      {/each}
    </ul>
  </section>
  <footer>
    <span>{items.filter((i) => !i.done).length} items left</span>
    <div class="filters">
      <button onclick={() => (filter = "all")}>All</button>
      <button onclick={() => (filter = "active")}>Active</button>
      <button onclick={() => (filter = "done")}>Done</button>
    </div>
  </footer>
</div>
`

function svelteLarge(rows: number): string {
  const lines = [
    `<script>`,
    `  let data = $state([])`,
    `</script>`,
    `<div class="grid">`,
    `  <table>`,
    `    <thead><tr><th>ID</th><th>Name</th><th>Value</th><th>Actions</th></tr></thead>`,
    `    <tbody>`,
  ]
  for (let i = 0; i < rows; i++) {
    lines.push(`      <tr class={data[${i}]?.selected ? "selected" : ""}>`)
    lines.push(`        <td>{data[${i}]?.id}</td>`)
    lines.push(`        <td>{data[${i}]?.name}</td>`)
    lines.push(`        <td>{data[${i}]?.value.toFixed(2)}</td>`)
    lines.push(`        <td><button onclick={() => select(${i})}>Select</button></td>`)
    lines.push(`      </tr>`)
  }
  lines.push(`    </tbody>`, `  </table>`, `</div>`)
  return lines.join('\n')
}

const VUE_SMALL = `<div class="counter">{{ count }}</div>`

const VUE_MEDIUM = `<div class="todo-app">
  <header>
    <h1>Todos</h1>
    <input
      type="text"
      placeholder="What needs to be done?"
      @keydown="(e) => { if (e.key === 'Enter') addTodo(e.target.value) }"
    />
  </header>
  <section class="main">
    <ul class="todo-list">
      <li v-for="item in items" :class="item.done ? 'completed' : ''">
        <input type="checkbox" :checked="item.done" @change="toggleTodo(item.id)" />
        <span>{{ item.text }}</span>
        <button @click="removeTodo(item.id)">x</button>
      </li>
    </ul>
  </section>
  <footer>
    <span>{{ items.filter((i) => !i.done).length }} items left</span>
    <div class="filters">
      <button @click="filter = 'all'">All</button>
      <button @click="filter = 'active'">Active</button>
      <button @click="filter = 'done'">Done</button>
    </div>
  </footer>
</div>`

function vueLarge(rows: number): string {
  const lines = [
    `<div class="grid">`,
    `  <table>`,
    `    <thead><tr><th>ID</th><th>Name</th><th>Value</th><th>Actions</th></tr></thead>`,
    `    <tbody>`,
  ]
  for (let i = 0; i < rows; i++) {
    lines.push(`      <tr :class="data[${i}]?.selected ? 'selected' : ''">`)
    lines.push(`        <td>{{ data[${i}]?.id }}</td>`)
    lines.push(`        <td>{{ data[${i}]?.name }}</td>`)
    lines.push(`        <td>{{ data[${i}]?.value.toFixed(2) }}</td>`)
    lines.push(`        <td><button @click="select(${i})">Select</button></td>`)
    lines.push(`      </tr>`)
  }
  lines.push(`    </tbody>`, `  </table>`, `</div>`)
  return lines.join('\n')
}

const REACT_SMALL = `
import { useState } from "react"

export function Counter() {
  const [count] = useState(0)
  return <div className="counter">{count}</div>
}
`

const REACT_MEDIUM = `
import { useState } from "react"

export function TodoList() {
  const [items] = useState([])
  const [filter, setFilter] = useState("all")
  return (
    <div className="todo-app">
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
      <section className="main">
        <ul className="todo-list">
          {items.map((item) => (
            <li key={item.id} className={item.done ? "completed" : ""}>
              <input type="checkbox" checked={item.done} onChange={() => toggleTodo(item.id)} />
              <span>{item.text}</span>
              <button onClick={() => removeTodo(item.id)}>x</button>
            </li>
          ))}
        </ul>
      </section>
      <footer>
        <span>{items.filter((i) => !i.done).length} items left</span>
        <div className="filters">
          <button onClick={() => setFilter("all")}>All</button>
          <button onClick={() => setFilter("active")}>Active</button>
          <button onClick={() => setFilter("done")}>Done</button>
        </div>
      </footer>
    </div>
  )
}
`

function reactLarge(rows: number): string {
  const lines = [
    `import { useState } from "react"`,
    `export function DataGrid() {`,
    `  const [data] = useState([])`,
    `  return (`,
    `    <div className="grid">`,
    `      <table>`,
    `        <thead><tr><th>ID</th><th>Name</th><th>Value</th><th>Actions</th></tr></thead>`,
    `        <tbody>`,
  ]
  for (let i = 0; i < rows; i++) {
    lines.push(`          <tr className={data[${i}]?.selected ? "selected" : ""}>`)
    lines.push(`            <td>{data[${i}]?.id}</td>`)
    lines.push(`            <td>{data[${i}]?.name}</td>`)
    lines.push(`            <td>{data[${i}]?.value.toFixed(2)}</td>`)
    lines.push(`            <td><button onClick={() => select(${i})}>Select</button></td>`)
    lines.push(`          </tr>`)
  }
  lines.push(`        </tbody>`, `      </table>`, `    </div>`, `  )`, `}`)
  return lines.join('\n')
}

// ─── Arms ────────────────────────────────────────────────────────────────────

type Id =
  | 'pyreon'
  | 'pyreon-pass'
  | 'solid'
  | 'svelte'
  | 'vue'
  | 'react-compiler'
  | 'oxc'
  | 'swc'
  | 'babel'
  | 'esbuild'
  | 'esbuild-floor'

const ARMS: readonly Arm<Id>[] = [
  { id: 'pyreon', label: 'Pyreon + OXC' },
  { id: 'pyreon-pass', label: 'Pyreon pass only', ranking: false },
  { id: 'solid', label: 'Solid (babel-preset-solid)', pkg: 'babel-preset-solid' },
  { id: 'svelte', label: 'Svelte 5 compile', pkg: 'svelte' },
  { id: 'vue', label: 'Vue compileTemplate', pkg: '@vue/compiler-sfc' },
  { id: 'react-compiler', label: 'React Compiler + react-jsx', pkg: 'babel-plugin-react-compiler' },
  { id: 'oxc', label: 'OXC JSX only (no reactivity)', pkg: 'oxc-transform', ranking: false },
  { id: 'swc', label: 'SWC JSX (esnext)', pkg: '@swc/core', ranking: false },
  { id: 'babel', label: 'Babel react-jsx', pkg: '@babel/core', ranking: false },
  { id: 'esbuild', label: 'esbuild transformSync', pkg: 'esbuild', ranking: false },
  { id: 'esbuild-floor', label: 'esbuild empty-input floor', pkg: 'esbuild', ranking: false },
]

const BABEL_OPTS: babel.InputOptions = {
  plugins: [[babelJsx, { runtime: 'automatic', importSource: '@pyreon/core' }]],
  parserOpts: { plugins: ['jsx', 'typescript'] },
  filename: 'bench.tsx',
  configFile: false,
  babelrc: false,
}
const SOLID_OPTS: babel.InputOptions = {
  presets: [[solidPreset, { generate: 'dom' }]],
  parserOpts: { plugins: ['jsx'] },
  filename: 'bench.jsx',
  configFile: false,
  babelrc: false,
}
const REACT_COMPILER_OPTS: babel.InputOptions = {
  plugins: [reactCompiler, [babelJsx, { runtime: 'automatic' }]],
  parserOpts: { plugins: ['jsx'] },
  filename: 'bench.jsx',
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
const ESBUILD_OPTS = { loader: 'tsx', jsx: 'automatic', jsxImportSource: '@pyreon/core' } as const

const oxcPass = (code: string): string => oxc.transformSync('bench.tsx', code, OXC_OPTS).code
const pyreonPass = (code: string): string => transformJSX(code, 'bench.tsx').code

/** One input per dialect for each op. */
interface Inputs {
  pyreon: string
  solid: string
  svelte: string
  vue: string
  react: string
}

const INPUTS: Record<string, Inputs> = {
  'Small (1 element)': { pyreon: SMALL, solid: SOLID_SMALL, svelte: SVELTE_SMALL, vue: VUE_SMALL, react: REACT_SMALL },
  'Medium (todo app)': { pyreon: MEDIUM, solid: SOLID_MEDIUM, svelte: SVELTE_MEDIUM, vue: VUE_MEDIUM, react: REACT_MEDIUM },
  'Large (10 rows)': { pyreon: LARGE_10, solid: solidLarge(10), svelte: svelteLarge(10), vue: vueLarge(10), react: reactLarge(10) },
  'Large (50 rows)': { pyreon: LARGE_50, solid: solidLarge(50), svelte: svelteLarge(50), vue: vueLarge(50), react: reactLarge(50) },
  'Large (100 rows)': {
    pyreon: LARGE_100,
    solid: solidLarge(100),
    svelte: svelteLarge(100),
    vue: vueLarge(100),
    react: reactLarge(100),
  },
}

/** The transform each arm runs on its own dialect's input; returns the emitted JavaScript. */
function transformFor(id: Id, inp: Inputs): () => string {
  switch (id) {
    case 'pyreon':
      return () => oxcPass(pyreonPass(inp.pyreon))
    case 'pyreon-pass':
      return () => pyreonPass(inp.pyreon)
    case 'solid':
      return () => babel.transformSync(inp.solid, SOLID_OPTS)?.code ?? ''
    case 'svelte':
      return () => svelteCompile(inp.svelte, { generate: 'client', filename: 'Bench.svelte' }).js.code
    case 'vue':
      return () => compileTemplate({ source: inp.vue, filename: 'Bench.vue', id: 'bench' }).code
    case 'react-compiler':
      return () => babel.transformSync(inp.react, REACT_COMPILER_OPTS)?.code ?? ''
    case 'oxc':
      return () => oxcPass(inp.pyreon)
    case 'swc':
      return () => swcTransform(inp.pyreon, SWC_OPTS).code
    case 'babel':
      return () => babel.transformSync(inp.pyreon, BABEL_OPTS)?.code ?? ''
    case 'esbuild':
      return () => esbuild.transformSync(inp.pyreon, ESBUILD_OPTS).code
    case 'esbuild-floor':
      return () => esbuild.transformSync('', ESBUILD_OPTS).code
  }
}

let sink = 0

// ─── Gates ───────────────────────────────────────────────────────────────────

/**
 * Every plain JSX transform must do the JSX transform and nothing else. The
 * probe uses syntax a downlevelling target rewrites; a transform whose output
 * lost it is doing extra work and its row would not be like for like.
 */
function assertLikeForLike(): void {
  const probe = 'const f = async (x) => <div class={x?.a ?? "b"}>{[...x].map((y) => <i>{y}</i>)}</div>'
  const arms: [string, (code: string) => string][] = [
    ['OXC', oxcPass],
    ['esbuild', (c) => esbuild.transformSync(c, ESBUILD_OPTS).code],
    ['SWC', (c) => swcTransform(c, SWC_OPTS).code],
    ['Babel', (c) => babel.transformSync(c, BABEL_OPTS)?.code ?? ''],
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
}

/** Markers each component's output must carry: its class names and a bound expression. */
const MARKERS: Record<string, string[]> = {
  'Small (1 element)': ['counter', 'count'],
  'Medium (todo app)': ['todo-app', 'completed', 'removeTodo', 'toggleTodo'],
  'Large (10 rows)': ['grid', 'selected', 'toFixed', 'select('],
  'Large (50 rows)': ['grid', 'selected', 'toFixed', 'select('],
  'Large (100 rows)': ['grid', 'selected', 'toFixed', 'select('],
}

/** The runtime import each reactive compiler's real output carries; absent means it did not compile the component. */
const COMPILED_MARKER: Partial<Record<Id, string>> = {
  solid: 'solid-js/web',
  svelte: 'svelte/internal/client',
  vue: 'function render',
  'react-compiler': 'react/compiler-runtime',
}

/**
 * Every arm's output for every input must parse as a JavaScript module and carry the component's markers. A compiler
 * that dropped part of the component, or failed and returned an empty string, fails here before any timing.
 */
function assertOutputs(): void {
  for (const [op, inp] of Object.entries(INPUTS)) {
    const vueErrors = compileTemplate({ source: inp.vue, filename: 'Bench.vue', id: 'bench' }).errors
    if (vueErrors.length > 0) throw new Error(`[correctness] Vue compileTemplate on "${op}": ${String(vueErrors[0])}`)
    for (const arm of ARMS) {
      if (arm.id === 'esbuild-floor') continue
      const out = transformFor(arm.id, inp)()
      const parsed = parseSync('out.js', out, { sourceType: 'module' })
      if (parsed.errors.length > 0) {
        throw new Error(`[correctness] ${arm.label} on "${op}": output does not parse: ${parsed.errors[0]?.message}`)
      }
      for (const m of MARKERS[op] ?? []) {
        if (!out.includes(m)) throw new Error(`[correctness] ${arm.label} on "${op}": output lacks "${m}"`)
      }
      // A reactive compiler that bails out silently (React Compiler skips a component it cannot prove safe and
      // returns the plain JSX transform) would be timed doing less than its job. Each must show its own runtime.
      const compiled = COMPILED_MARKER[arm.id]
      if (compiled !== undefined && !out.includes(compiled)) {
        throw new Error(
          `[correctness] ${arm.label} on "${op}": output lacks "${compiled}", so the compiler did not compile this component (bail-out or wrong mode)`,
        )
      }
      if (arm.id === 'oxc' || arm.id === 'swc' || arm.id === 'babel' || arm.id === 'esbuild') {
        if (out.includes('<div')) throw new Error(`[correctness] ${arm.label} on "${op}": JSX left in the output`)
      }
    }
  }
}

// ─── Run ─────────────────────────────────────────────────────────────────────

const ITERS: Record<string, number> = {
  'Small (1 element)': 2_000,
  'Medium (todo app)': 400,
  'Large (10 rows)': 300,
  'Large (50 rows)': 80,
  'Large (100 rows)': 40,
}

const backend = loadNativeBinding(new URL('../../../packages/core/compiler/src/jsx.ts', import.meta.url).href)
  ? 'native (Rust, napi-rs)'
  : 'JS fallback (no native binary found: NOT the backend users get)'

await runRivalBench<Id>({
  title: `Compiler: Pyreon (backend: ${backend}) vs reactive compilers (own dialects) and plain JSX transforms`,
  pyreon: 'pyreon',
  arms: ARMS,
  sink: () => sink,
  unit: 'ns per file',
  ops: Object.fromEntries(
    Object.entries(INPUTS).map(([op, inp]) => [
      op,
      {
        note: `input bytes — Pyreon/JSX ${inp.pyreon.length}, Solid ${inp.solid.length}, Svelte ${inp.svelte.length}, Vue template ${inp.vue.length}, React ${inp.react.length}`,
        iters: ITERS[op] ?? 100,
        warmup: Math.max(20, Math.round((ITERS[op] ?? 100) / 4)),
        make: (id: Id) => {
          const run = transformFor(id, inp)
          return () => {
            sink = (sink + run().length) | 0
          }
        },
      },
    ]),
  ),
  gate: () => {
    assertLikeForLike()
    assertOutputs()
  },
  footnotes: [
    'INPUTS DIFFER BY DIALECT: the reactive peers each compile the same component written in their own dialect (sources in the file). Plain JSX transforms (non-ranking) compile the Pyreon input and do no reactive analysis.',
    'Vue compiles the template only; Svelte compiles the whole component; Solid and React Compiler run on Babel (JavaScript), Pyreon on its Rust backend. esbuild pays a per-call channel to its Go service: read the esbuild row minus its empty-input floor beside the in-process rows.',
  ],
})
