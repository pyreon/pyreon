/**
 * Plain Mode pre-pass — JS ↔ Rust BYTE-EQUALITY gate.
 *
 * The JS `transformPlain` is the ORACLE; the native `transform_plain`
 * (`native/src/plain.rs`) must match it byte-for-byte — output code AND the
 * full warnings array (message, line, column, code) — plus null-verdict
 * parity for non-plain files. Two tiers:
 *
 *   1. a hand-curated corpus covering every dialect feature (the shapes
 *      `plain.test.ts` locks, one per mechanism);
 *   2. a seeded grammar fuzz over the combinatoric space between them —
 *      the discipline that found the auto-call divergences in the JSX
 *      backends (`fuzz-equivalence.test.ts`), aimed at the pre-pass.
 *
 * A divergence indicts exactly one implementation; fix BOTH in one PR.
 * Seed count: PYREON_FUZZ_SEEDS (default 300).
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { transformPlain } from '../plain'
import { resolveReads, rewrittenReads } from './_scope-oracle'

const require2 = createRequire(import.meta.url)

let nativePlain:
  | ((code: string, filename: string, knownSignals: string[] | null) =>
      | {
          code: string
          warnings: Array<{ message: string; line: number; column: number; code: string }>
          mapMappings?: string | null
        }
      | null)
  | null = null

try {
  const native = require2(join(__dirname, '..', '..', 'native', 'pyreon-compiler.node'))
  if (typeof native.transformPlain === 'function') nativePlain = native.transformPlain
} catch {
  // Native not available — skip
}

const describeNative = nativePlain ? describe : describe.skip

function compare(code: string, filename = 'eq.tsx', knownSignals?: string[]) {
  const js = transformPlain(code, filename, knownSignals ? { knownSignals } : {})
  const rs = nativePlain!(code, filename, knownSignals ?? null)
  if (js === null) {
    expect(rs, `native must return null where JS does\n${code}`).toBeNull()
    return
  }
  expect(rs, `native must transform where JS does\n${code}`).not.toBeNull()
  if (js.code !== rs!.code) {
    const a = js.code.split('\n')
    const b = rs!.code.split('\n')
    const diffs: string[] = []
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) diffs.push(`line ${i + 1}:\n  JS: ${a[i]}\n  RS: ${b[i]}`)
    }
    expect.fail(`code diverged on:\n${code}\n${diffs.join('\n')}`)
  }
  expect(rs!.warnings, `warnings diverged on:\n${code}`).toEqual(js.warnings)
  // The pre-pass map is part of the backend contract (#4418).
  expect(rs!.mapMappings, `source map diverged on:\n${code}`).toBe(js.map?.mappings)
}

const HEADER = `'use plain'\nimport { state, derived, effect } from '@pyreon/core/plain'\n`

describeNative('plain pre-pass corpus equivalence', () => {
  const CORPUS: Array<[string, string]> = [
    ['counter + writes', `${HEADER}let count = state(0)\nconst inc = () => { count = count + 1 }\nconst bump = () => { count += 2 }\nconst dec = () => { count-- }\nconst post = () => take(count++)\nconst pre = () => take(++count)\nconst orr = () => { count ||= 5 }\nconst expr = () => take(count = 9)\nexport const read = () => count\n`],
    ['deep state full surface', `${HEADER}let user = state({ name: 'Ada', tags: ['a'] })\nlet todos = state([{ id: 1, done: false }])\nconst f = () => { todos[0].done = true }\nconst g = () => { todos.push({ id: 2, done: false }) }\nconst h = () => { user.name = 'Bo' }\nconst r = () => { user = { name: 'Cy', tags: [] } }\nconst rv = () => take(user = { name: 'D', tags: [] })\nconst n = () => user.name\nconst chain = () => todos[0].done\n`],
    ['state.raw + non-literal', `${HEADER}let cfg = state.raw({ big: true })\nlet dyn = state(makeConfig())\nconst m = () => { cfg.big = false }\nconst m2 = () => { dyn.k = 1 }\nexport const read = () => [cfg.big, dyn]\n`],
    ['derived expr + thunk + block', `${HEADER}let a = state(1)\nlet b = state(2)\nconst s = derived(a + b)\nconst t = derived(() => a * b)\nconst u = derived(() => { return a - b })\nconst tern = derived(a > 1 ? b + 1 : b - 1)\n`],
    ['effect total tracking', `${HEADER}let a = state(1)\nlet b = state(2)\nlet gate = state(false)\neffect(() => { if (gate) log(a); else log(b) })\neffect(() => { log(a); if (gate) log(b) })\neffect(async () => { await tick(); log(a) })\neffect(() => { const inner = () => log(b); inner() })\n`],
    ['effect conditional exits', `${HEADER}let a = state(1)\nlet b = state(2)\neffect(() => { if (a > 1) return; log(b) })\n`],
    ['deep-state member paths in effects', `${HEADER}let user = state({ name: 'a', age: 1 })\nlet flag = state(false)\neffect(() => { if (flag) log(user.name) })\neffect(() => { log(user.name) })\neffect(() => { if (flag) user.age = 2 })\neffect(() => { if (flag) log(user[0], user?.name) })\n`],
    ['props destructuring param + body', `${HEADER}export function Card({ name, size = 'm' }) {\n  return <div title={size}>{name}</div>\n}\nexport function Row(props) {\n  const { label } = props\n  return <span>{label}</span>\n}\n`],
    ['props collision + complex bail', `${HEADER}export function A({ x }) {\n  const props = {}\n  return <b>{x}</b>\n}\nexport function B({ a, ...rest }) {\n  return <i>{a}</i>\n}\n`],
    ['reactive early return', `${HEADER}let loading = state(true)\nexport function View() {\n  let local = state(0)\n  if (loading) return <p>spin</p>\n  return <button onClick={() => { local++ }}>{local}</button>\n}\n`],
    ['async component early return (not wrapped)', `${HEADER}export const Body = async (props) => {\n  let head = state.raw({})\n  if (props.slug === undefined) return <p>none</p>\n  const data = await load(props.slug)\n  head = data\n  return <article>{data.title}</article>\n}\n`],
    ['early return hoisted bail', `${HEADER}let loading = state(true)\nexport function View() {\n  if (loading) return <p>spin</p>\n  var tail = 1\n  return <b>{tail}</b>\n}\n`],
    ['shadowing discipline', `${HEADER}let count = state(5)\nfunction helper(count) { return count + 1 }\nconst arrow = (count) => count * 2\nexport function C() {\n  const count = 'local'\n  return <i>{count}</i>\n}\nexport const read = () => count\n`],
    ['emit-name collisions', `'use plain'\nimport { state, derived } from '@pyreon/core/plain'\nconst signal = () => null\nconst computed = () => null\nconst createStore = () => null\nlet a = state(1)\nlet u = state({ k: 1 })\nconst d = derived(a * 2)\n`],
    ['existing reactivity import merge', `'use plain'\nimport { state } from '@pyreon/core/plain'\nimport { batch, untrack } from '@pyreon/reactivity'\nlet a = state(1)\nexport const f = () => batch(() => { a = untrack(() => a) + 1 })\n`],
    ['directive-only activation', `'use plain'\nexport const x = 1\n`],
    ['marker-import-only activation', `import { state } from '@pyreon/core/plain'\nlet n = state(1)\nexport const read = () => n\n`],
    ['imported-state (knownSignals)', `${HEADER}const f = () => remote + 1\nconst g = () => { remote = 5 }\nconst h = () => { remote.k = 1 }\nconst i = () => { remote.n++ }\nlet mine = state(0)\neffect(() => { log(remote, mine) })\n`],
    ['object shorthand + spreads', `${HEADER}let count = state(0)\nlet user = state({ a: 1 })\nconst o = { count, user, other }\nconst arr = [...list, count]\nconst obj = { ...base, k: count }\n`],
    ['writes: destructuring-assign + for-of head', `${HEADER}let a = state(0)\nlet u = state({ k: 1 })\n;({ a } = src)\n;[a] = src2\nfor (a of list) { log(a) }\nfor (u of list) { log(u) }\n`],
    ['marker misuse warnings', `${HEADER}state(5)\nconst x = [derived(1)]\neffect(42)\n`],
    ['JSX breadth', `${HEADER}let n = state(1)\nlet u = state({ k: 'v' })\nexport const App = () => (\n  <>\n    <div title={n} data-k={u.k} {...spread}>\n      {n}\n      <span>{u.k > 'a' ? n : 0}</span>\n      {list.map((it) => <b key={it}>{n}</b>)}\n    </div>\n  </>\n)\n`],
    ['statement breadth', `${HEADER}let a = state(1)\nexport function f() {\n  for (let i = 0; i < a; i++) { log(a) }\n  while (a > 0) { break }\n  do { break } while (a > 0)\n  switch (a) { case a: log(a); break; default: break }\n  try { log(a) } catch (e) { log(e, a) } finally { log(a) }\n  outer: { log(a); break outer }\n  throw new Error(String(a))\n}\nexport class K {\n  static v = a\n  m() { return a }\n}\n`],
    ['TS surface', `${HEADER}let n = state<number>(0)\nlet u = state({ k: 1 } as const)\nconst d = derived((n as number) * 2)\nexport function C({ label }: { label?: string }) {\n  const v = (n satisfies number)!\n  return <b title={label}>{v}</b>\n}\ninterface Foo { x: number }\ntype Bar = Foo\nexport enum E { A }\n`],
    ['not plain — classic file', `import { signal } from '@pyreon/reactivity'\nconst a = signal(0)\nexport const read = () => a()\n`],
    ['contains the token but not plain', `const s = "'use plain' is a directive"\nexport const y = s\n`],
    ['await + tracked frames', `${HEADER}let a = state(1)\nlet b = state(2)\neffect(async () => { log(a); await tick(); log(b); if (a) log(b) })\n`],
    ['nested effects + derived in component', `${HEADER}let a = state(1)\nexport function C() {\n  let local = state({ deep: { n: 1 } })\n  const d = derived(local.deep.n + a)\n  effect(() => { if (a) log(local.deep.n) })\n  const set = () => { local.deep.n = 5 }\n  return <div onClick={set}>{d}</div>\n}\n`],
    ['template literals + tagged', `${HEADER}let a = state(1)\nconst t = \`v=\${a}\`\nconst g = tag\`x\${a}\`\n`],
    ['classes + getters', `${HEADER}let a = state(1)\nexport class W {\n  [a]() { return 1 }\n  p = a\n}\nconst c = class Named { m() { return a } }\n`],
    ['export forms', `${HEADER}export let shared = state(0)\nexport const dd = derived(shared * 2)\nexport default function App() { return <b>{shared}</b> }\n`],
    ['destructuring assignment onto state', `${HEADER}let a = state(1)\nlet b = state(2)\nlet u = state({ k: 1 })\nlet local = 0\nexport const swap = () => { [a, b] = [b, a] }\nexport const o = (x) => ({ a, b: local, c: u = { k: 9 } } = x)\nexport const n = (x) => { ;({ x: [a = b + 1, ...rest], y: { z: b }, [a]: q, ...r2 } = x) }\nexport const ord = (x) => { [a, b = a] = x; [b = a, a] = x; [a, b = () => a] = x }\nexport const mem = (x) => { [obj.p, u.k, a] = x }\nexport const skip = (x) => { [local, other] = x }\nconst d = derived(a + 1)\nexport const bad = (x) => { [d] = x }\nexport function C({ p }) { ;[p] = [1]; return <b>{p}</b> }\n`],
    ['props rest + nested destructuring', `${HEADER}export function Card({ title, user: { name, age = 1 }, ...rest }) {\n  return <div {...rest}>{title}{name}{age}</div>\n}\nexport const Row = ({ label, ...rest }) => <li {...rest}>{label}</li>\nexport const Paren = ({ label, ...rest }) => (<li {...rest}>{label}</li>)\nexport function Body(props) {\n  const { a, ...others } = props\n  return <b {...others}>{a}</b>\n}\nexport function Bad({ x: { y, ...deep } }) { return <i>{y}</i> }\nexport function Bad2({ [k]: v }) { return <i>{v}</i> }\nexport function Bad3({ o: { p } = {} }) { return <i>{p}</i> }\n`],
    ['props rest with collision + existing import', `'use plain'\nimport { state } from '@pyreon/core/plain'\nimport { batch } from '@pyreon/reactivity'\nconst __plainSplitProps = 1\nlet n = state(0)\nexport function C({ a, ...rest }) { return <p {...rest} onClick={() => batch(() => { n++ })}>{a}{n}</p> }\n`],
    ['state.from / derived.from adoption', `${HEADER}import { useStorage } from '@pyreon/storage'\nexport function C() {\n  let theme = state.from(useStorage('theme', 'light'))\n  const total = derived.from(cart.total)\n  let cast = state.from(make() as never)\n  const bad = state.from(a, b)\n  const bad2 = derived.from(...xs)\n  return <button onClick={() => { theme = theme === 'light' ? 'dark' : 'light'; total = 1 }}>{theme}{total}{cast}</button>\n}\n`],
    ['signalOf escape hatch', `'use plain'\nimport { state, derived, signalOf } from '@pyreon/core/plain'\nlet a = state(1)\nlet u = state({ k: 1 })\nconst d = derived(a * 2)\nregister(signalOf(a), signalOf(u), signalOf(d))\nconst o = { a: signalOf(a as number) }\nexport default signalOf(a)\nexport function C({ p }) { return <b>{signalOf(p)}</b> }\nconst bad = signalOf(a, u)\nconst bad2 = signalOf(notState)\nconst bad3 = signalOf(a + 1)\n`],
    ['signalOf shorthand restore', `'use plain'\nimport { state, derived, signalOf } from '@pyreon/core/plain'\nlet a = state(1)\nconst d = derived(a + 1)\nexport const s = { a: signalOf(a), d: signalOf<typeof d>(d), b: signalOf(a), [a]: signalOf(a), get g() { return signalOf(a) } }\n`],
    ['signalOf imported-state + shadowed marker', `'use plain'\nimport { state, signalOf } from '@pyreon/core/plain'\nregister(signalOf(remote))\nfunction f(signalOf) { return signalOf(remote) }\n`],
    ['sequence + logical + conditional positions', `${HEADER}let a = state(1)\nconst s = (log(a), a)\nconst l = a && a + 1\nconst n = a ?? 5\nconst t = a ? a : -a\nconst v = !a\nconst y = typeof a\n`],
  ]

  it.each(CORPUS)('%s', (_name, code) => {
    compare(code, 'eq.tsx', code.includes('remote') ? ['remote'] : undefined)
  })

  it('.ts / .jsx / .js filenames', () => {
    compare(`'use plain'\nimport { state } from '@pyreon/core/plain'\nexport let n = state(1)\nexport const read = () => n\n`, 'store.ts')
    compare(`'use plain'\nimport { state } from '@pyreon/core/plain'\nlet n = state(1)\nexport const App = () => <b>{n}</b>\n`, 'view.jsx')
  })
})

// ─── Seeded fuzz ───────────────────────────────────────────────────────────

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T,>(r: () => number, arr: readonly T[]): T => arr[Math.floor(r() * arr.length)]!
const int = (r: () => number, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1))

/**
 * Containers the pre-pass once skipped (it listed the ones it entered): a read
 * in a destructuring default, decorator, class field / accessor / static
 * block, TS parameter property, enum initializer, namespace, computed key,
 * `import()` options or `#p in`. Each `@R@` is a generated read.
 */
const CONTAINER_SITES = [
  'export const Card = ({ icon = @R@ }) => <i>{icon}</i>',
  'export function Pick(a = @R@, { b = @R@ } = {}) { return [a, b] }',
  'namespace NS { export const V = () => @R@ }',
  '@dec(@R@) class DK { @dec(@R@) m() {} accessor el = @R@; static { log(@R@) } }',
  'class EK extends mk(@R@) { constructor(public a = @R@) { super() } }',
  'for (const { q = @R@ } of xs) log(q)',
  'try { g() } catch ({ m = @R@ }) { log(m) }',
  'const { ca = @R@, cb: [cc = @R@] } = o',
  'let la; ({ la = @R@ } = o)',
  'enum E { A = take(@R@) }',
  'const enum CE { A = take(@R@) }',
  'const o2 = { [take(@R@)]: 1, m(a = @R@) { return a } }',
  'log(import("x", { with: take(@R@) }))',
  'class PK { #p; static t(o) { return #p in take(@R@) } }',
]

/**
 * Sites that SHADOW a plain binding `@N@` (its declared name): the scope
 * oracle (TypeScript's checker) decides which reads are still the state.
 */
const SHADOW_SITES = [
  'class SB { static { log(@N@); function @N@() { return 1 } } }',
  'namespace NH { export const r = @N@; function @N@() { return 1 } }',
  'namespace NQ.@N@ { log(@N@) }',
  'namespace NM { export const @N@ = 1 }\nnamespace NM { log(@N@) }',
  'namespace NT { namespace @N@ { export type T = 1 }; log(@N@) }',
  '{ log(@N@); function @N@() { return 1 } }',
  'switch (k) { case 1: log(@N@); function @N@() { return 1 } }',
  'function sh(@N@ = 1) { return @N@ + take(1) }',
]

function generate(seed: number): string {
  const r = rng(seed)
  // Marker imports are sometimes ALIASED — the pre-pass resolves markers by
  // their local name, and the codemod emits `plainState`-style aliases.
  const aliased = r() > 0.8
  const S = aliased ? 'plainState' : 'state'
  const D = aliased ? 'plainDerived' : 'derived'
  const SO = aliased ? 'plainSignalOf' : 'signalOf'
  const lines: string[] = [
    `'use plain'`,
    aliased
      ? `import { state as plainState, derived as plainDerived, effect, signalOf as plainSignalOf } from '@pyreon/core/plain'`
      : `import { state, derived, effect, signalOf } from '@pyreon/core/plain'`,
  ]
  const scalars: string[] = []
  const stores: string[] = []
  for (let i = 0; i < int(r, 1, 3); i++) {
    const name = `s${i}`
    if (r() > 0.5) {
      lines.push(`let ${name} = ${S}(${int(r, 0, 9)})`)
      scalars.push(name)
    } else {
      lines.push(`let ${name} = ${S}({ n: ${int(r, 0, 9)}, tag: 'x' })`)
      stores.push(name)
    }
  }
  if (r() > 0.6) {
    lines.push(`let raw0 = ${S}.raw({ big: ${r() > 0.5} })`)
  }
  // Adopted library signals (state.from / derived.from).
  if (r() > 0.6) {
    lines.push(`let ext0 = ${S}.from(useExternal())`)
    scalars.push('ext0')
  }
  if (r() > 0.7) lines.push(`const ro0 = ${D}.from(lib.total)`)
  const readables = [...scalars, ...stores.map((s) => `${s}.n`)]
  if (readables.length === 0) readables.push('0')
  for (let i = 0; i < int(r, 0, 2); i++) {
    const body = pick(r, [
      `${pick(r, readables)} + ${pick(r, readables)}`,
      `${pick(r, readables)} * 2`,
      `${pick(r, readables)} > 3 ? ${pick(r, readables)} : -1`,
    ])
    lines.push(r() > 0.5 ? `const d${i} = ${D}(${body})` : `const d${i} = ${D}(() => ${body})`)
    readables.push(`d${i}`)
  }
  // mutators
  let m = 0
  for (const s of scalars) {
    lines.push(
      pick(r, [
        `export const m${m} = () => { ${s} = ${s} + 1 }`,
        `export const m${m} = () => { ${s} += ${int(r, 1, 3)} }`,
        `export const m${m} = () => { ${s}++ }`,
        `export const m${m} = () => take(${s}--)`,
        `export const m${m} = () => { ${s} ||= ${int(r, 1, 9)} }`,
      ]),
    )
    m++
  }
  for (const s of stores) {
    lines.push(
      pick(r, [
        `export const m${m} = () => { ${s}.n = ${int(r, 0, 9)} }`,
        `export const m${m} = () => { ${s}.n++ }`,
        `export const m${m} = () => { ${s} = { n: ${int(r, 0, 9)}, tag: 'y' } }`,
        `export const m${m} = () => { ${s} += 1 }`,
      ]),
    )
    m++
  }
  // Identity uses (signalOf) in every position the codemod emits them.
  const bindings = [...scalars, ...stores]
  if (bindings.length > 0 && r() > 0.4) {
    const b = pick(r, bindings)
    lines.push(
      pick(r, [
        `register(${SO}(${b}))`,
        `export const box = { ${b}: ${SO}(${b}), other: 1 }`,
        `use({ items: ${SO}<typeof ${b}>(${b}), by: (x) => x })`,
        `export const sub = () => ${SO}(${b}).subscribe(() => {})`,
        `export default ${SO}(${b})`,
      ]),
    )
  }
  // Destructuring assignment onto state (swap, defaults, rest, nesting, stores).
  if (scalars.length >= 2 && r() > 0.4) {
    const [a, b] = [scalars[0]!, scalars[1]!]
    lines.push(
      pick(r, [
        `export const sw = () => { [${a}, ${b}] = [${b}, ${a}] }`,
        `export const df = (x) => { [${a}, ${b} = ${a}] = x }`,
        `export const rs = (x) => ([${a}, ...rest0] = x)`,
        `export const ob = (x) => { ;({ p: ${a}, q: { r: ${b} = 1 } } = x) }`,
        `export const ex = (x) => take([${a}, ${b}] = x)`,
      ]),
    )
  }
  if (stores.length > 0 && r() > 0.6) lines.push(`export const ld = (x) => { ;({ ${stores[0]} } = x) }`)
  // effect with branch/await/nested-fn shapes
  if (r() > 0.3) {
    const a = pick(r, readables)
    const b = pick(r, readables)
    lines.push(
      pick(r, [
        `effect(() => { if (${a} > 2) log(${b}) })`,
        `effect(() => { log(${a}); if (${a} > 1) return; log(${b}) })`,
        `effect(async () => { await tick(); log(${a}) })`,
        `effect(() => { const f = () => log(${a}); if (${b}) f() })`,
      ]),
    )
  }
  // a component
  const title = pick(r, readables)
  const children: string[] = []
  for (let i = 0; i < int(r, 1, 3); i++) {
    const v = pick(r, readables)
    children.push(
      pick(r, [`{${v}}`, `<span>{${v}}</span>`, `{${v} > 2 ? 'hi' : 'lo'}`, `<b data-v={${v}}>x</b>`]),
    )
  }
  const propsShape = pick(r, [
    '({ label })',
    "({ label, size = 'm' })",
    '(props)',
    '({ label, ...rest })',
    '({ label, user: { name, age = 1 } })',
    '({ label, user: { name }, ...rest })',
  ])
  const early = r() > 0.6 && scalars.length > 0 ? `  if (${scalars[0]} > 99) return <p>max</p>\n` : ''
  lines.push(
    `export function View${propsShape} {\n${early}  return <div title={${title}}>${children.join('|')}</div>\n}`,
  )
  // A container site (or a shadowing one), drawn from its own stream so every
  // earlier seed is unchanged. It is always the LAST statement (`/*site*/`).
  const rc = rng((seed ^ 0x85ebca6b) >>> 0)
  if (rc() < 0.4) {
    const shadow = bindings.length > 0 && rc() < 0.35
    const site = shadow
      ? pick(rc, SHADOW_SITES).replace(/@N@/g, pick(rc, bindings))
      : pick(rc, CONTAINER_SITES).replace(/@R@/g, () => pick(rc, readables))
    lines.push(`/*site*/ ${site}`)
  }

  return lines.join('\n') + '\n'
}

const SEEDS = Math.max(1, Number((process.env as Record<string, string | undefined>).PYREON_FUZZ_SEEDS) || 300)

/**
 * The scope oracle over a seed's container site: for every plain binding the
 * seed declares, the reads TypeScript resolves to it inside the site must be
 * exactly the ones the pre-pass rewrote (the rest of the program has writes,
 * \`signalOf\` and destructuring rewrites that do not map one to one).
 */
function scopeOracle(code: string, seed: number, out: { checked: number; skipped: number; mismatches: string[] }): void {
  const from = code.indexOf('/*site*/')
  // A \`const enum\` read is left as written on purpose (a call is a type error there).
  if (from < 0 || code.includes('const enum', from)) return
  const compiled = transformPlain(code, `fuzz-${seed}.tsx`)!.code
  const outFrom = compiled.indexOf('/*site*/')
  for (const m of code.matchAll(/^let (\w+) = /gm)) {
    const name = m[1]!
    const oracle = resolveReads(code, name, from)
    if (oracle.invalid !== null) {
      out.skipped++
      continue
    }
    const rewritten = rewrittenReads(compiled, name, outFrom)
    if (rewritten.length !== oracle.reads.length || rewritten.length === 0) {
      out.skipped++
      continue
    }
    out.checked++
    if (rewritten.some((r, i) => r !== oracle.reads[i])) {
      out.mismatches.push(`seed ${seed}, \`${name}\`: oracle ${JSON.stringify(oracle.reads)} pre-pass ${JSON.stringify(rewritten)}\n${code}`)
    }
  }
}

describeNative(`plain pre-pass fuzz equivalence (${SEEDS} seeds)`, () => {
  it('every seed is byte-identical across implementations', () => {
    // Anti-vacuity: a fuzz only covers what its grammar GENERATES. Count each
    // feature across the run and require it to appear — an edit that stops
    // generating a shape fails here instead of silently shrinking coverage.
    const FEATURES: Record<string, RegExp> = {
      'deep state': /= (?:plainState|state)\(\{/,
      'state.raw': /\.raw\(/,
      'state.from': /(?:State|state)\.from\(/,
      'derived.from': /(?:Derived|derived)\.from\(/,
      signalOf: /ignalOf(?:<[^>]*>)?\(/,
      'signalOf type argument': /ignalOf<typeof/,
      'aliased markers': /as plainState/,
      'destructuring assignment': /\] = \[|\] = x|\} = x\)/,
      'destructuring default': /\[\w+, \w+ = \w+\] = x/,
      'props rest': /\.\.\.rest \}\)/,
      'nested props': /user: \{/,
      'total-tracking effect': /effect\(/,
      'reactive early return': /return <p>max<\/p>/,
      'container site': /\/\*site\*\//,
      'shadowing site': /SB \{|NH \{|NQ\.|NM \{|NT \{|\{ log\(\w+\); function|case 1: log|function sh\(/,
    }
    const seen = new Map<string, number>()
    const oracle = { checked: 0, skipped: 0, mismatches: [] as string[] }
    for (let seed = 1; seed <= SEEDS; seed++) {
      const code = generate(seed)
      for (const [name, re] of Object.entries(FEATURES)) if (re.test(code)) seen.set(name, (seen.get(name) ?? 0) + 1)
      compare(code, `fuzz-${seed}.tsx`)
      scopeOracle(code, seed, oracle)
    }
    // The oracle checked real site reads, not an empty region.
    expect(oracle.checked, JSON.stringify(oracle)).toBeGreaterThan(SEEDS * 0.05)
    expect(oracle.mismatches, oracle.mismatches.join('\n\n')).toEqual([])
    const floor = Math.max(1, Math.floor(SEEDS * 0.01))
    for (const name of Object.keys(FEATURES)) {
      expect(seen.get(name) ?? 0, `fuzz grammar never generated: ${name}`).toBeGreaterThanOrEqual(floor)
    }
  })
})
