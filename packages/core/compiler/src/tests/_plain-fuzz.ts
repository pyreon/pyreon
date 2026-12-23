/* oxlint-disable complexity -- the seeded grammar is one decision tree per program, moved verbatim from plain-native-equivalence.test.ts (where the baseline held it); splitting it would reorder the PRNG draws and change every seed */
/**
 * The seeded Plain Mode program generator, shared by
 * `plain-native-equivalence.test.ts` (JS ≡ native fuzz + the scope oracle over
 * each seed's container site) and `scripts/plain-no-regression.ts`.
 */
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
  'try { log(@N@); function @N@() { return 1 } } catch {}',
  'function dh() { log(@N@); declare function @N@(): void }',
  '{ log(@N@); function @N@() { return 1 } }',
  'switch (k) { case 1: log(@N@); function @N@() { return 1 } }',
  'function sh(@N@ = 1) { return @N@ + take(1) }',
]

/**
 * Props defaults that hold a closure reading `@L@` — a later key (`lk`), a
 * later parameter (`lp`) or a plain read — in the positions the TDZ rule tells
 * apart: stored (the default, a literal, a component attribute, a branch of
 * \`?:\`), run now (a call, an IIFE, a getter read, a DOM attribute, a JSX
 * child), and another default's closure, stored or called.
 */
const PROPS_DEFAULTS = [
  '() => @L@',
  '{ f: () => @L@ }',
  '[() => @L@]',
  'call(() => @L@)',
  '(() => @L@)()',
  '{ get v() { return @L@ } }.v',
  '<X r={() => @L@} />',
  '<NS.X r={() => @L@} />',
  '<u title={() => @L@} />',
  '<X>{() => @L@}</X>',
  '@R@ ? () => @L@ : null',
  'f0',
  'f0()',
]

export function generate(seed: number): string {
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
  // A component whose props defaults hold closures (the TDZ allow-list), drawn
  // from its own stream so the statements above are unchanged for every seed.
  const rp = rng((seed ^ 0x27d4eb2f) >>> 0)
  if (rp() < 0.5) {
    const def = (): string =>
      pick(rp, PROPS_DEFAULTS)
        .replace(/@L@/g, () => pick(rp, ['lk', 'lp', pick(rp, readables)]))
        .replace(/@R@/g, () => pick(rp, readables))
    lines.push(`export function PD({ f0 = ${def()}, a0 = ${def()}, a1 = ${def()}, lk }, lp) { return <p>{a0}{a1}{lk}</p> }`)
  }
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

