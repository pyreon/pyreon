/**
 * Round-trip fuzz oracle: CLASSIC program → `migrateToPlain` codemod →
 * plain compile → behavioral diff against the DIRECT classic compile.
 *
 * The codemod (classic → plain) and the compiler (plain → classic
 * primitives) form a loop — so they verify each other. A seeded grammar
 * generates classic programs (signals, computeds over ternaries/arith,
 * effects, mutators via .set/.update, JSX text/attr/ternary children); each
 * seed is codemodded, BOTH dialects are compiled through the real
 * `transformJSX`, mounted, and driven through every mutator with the DOM
 * compared at each step. A divergence indicts exactly one of two components.
 *
 * Seed count: PYREON_FUZZ_SEEDS (default 40). Failures print the seed, the
 * classic source, and the migrated source for direct reproduction.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { migrateToPlain } from '@pyreon/compiler'
import { compilePlainModule, mountComponent } from './plain-harness'

afterEach(() => {
  document.body.innerHTML = ''
})

// Deterministic PRNG (mulberry32) — Date.now()/Math.random() would make a
// failing seed unreproducible.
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

interface Program {
  classic: string
  mutators: string[]
}

/** Generate a CLASSIC program: signals, computeds, mutators, a View. */
function generate(seed: number): Program {
  const r = rng(seed)
  const nSignals = int(r, 1, 3)
  const signals = Array.from({ length: nSignals }, (_, i) => `s${i}`)
  const decls: string[] = []
  for (const s of signals) {
    const value = `signal(${int(r, 0, 9)})`
    // A `var` of an inner block belongs to the whole module.
    decls.push(r() < 0.2 ? `if (keep(true)) { var ${s} = ${value} }` : `const ${s} = ${value}`)
  }

  const nComputed = int(r, 0, 2)
  const computeds: string[] = []
  for (let i = 0; i < nComputed; i++) {
    const a = pick(r, signals)
    const b = pick(r, signals)
    const body = pick(r, [
      `${a}() + ${b}()`,
      `${a}() * 2`,
      `${a}() > 3 ? ${b}() + 10 : ${b}() - 1`,
      `${a}() % 2 === 0 ? 'even' : 'odd'`,
    ])
    computeds.push(`c${i}`)
    decls.push(`const c${i} = computed(() => ${body})`)
  }

  const mutators: string[] = []
  /** Functions written above the signals they use: they run later. */
  const above: string[] = []
  let m = 0
  for (const s of signals) {
    const functions = [
      `export const m${m} = () => { ${s}.set(${s}() + ${int(r, 1, 3)}) }`,
      `export const m${m} = () => { ${s}.set(${int(r, 0, 9)}) }`,
      `export const m${m} = () => { ${s}.update((v) => v * 2 + 1) }`,
      // expression-bodied setters — the codemod block-wraps them
      `export const m${m} = () => ${s}.set(${s}() + ${int(r, 1, 3)})`,
      `export const m${m} = () => ${s}.update((v) => v + 3)`,
      // an .update body that READS another binding — its rewrite must survive
      `export const m${m} = () => { ${s}.update((v) => v + ${pick(r, signals)}() + 1) }`,
      `export const m${m} = () => { ${s}.update((v) => { const n = v + ${pick(r, signals)}(); return n }) }`,
      `export function m${m}() { keep(${s}).set(${s}.peek() + 1) }`,
    ]
    const statements = [
      // signal IDENTITY handed to other code — the codemod emits signalOf
      `const box${m} = { ${s} }\nexport const m${m} = () => { box${m}.${s}.set(${int(r, 10, 19)}) }`,
      `const hold${m} = keep(${s})\nexport const m${m} = () => { hold${m}.set(hold${m}() + 1) }`,
    ]
    if (r() < 0.3) above.push(pick(r, functions))
    else decls.push(pick(r, [...functions, ...statements]))
    mutators.push(`m${m}`)
    m++
  }

  const readables = [...signals.map((s) => `${s}()`), ...computeds.map((c) => `${c}()`)]
  const children: string[] = []
  const nChildren = int(r, 1, 3)
  for (let i = 0; i < nChildren; i++) {
    const v = pick(r, readables)
    children.push(
      pick(r, [
        `{${v}}`,
        `<span>{${v}}</span>`,
        `{${v} > 2 ? 'hi' : 'lo'}`,
        `<b data-v={${v}}>x</b>`,
        // a BARE signal in a JSX slot is a read in both dialects
        `{${pick(r, signals)}}`,
        `<i data-s={${pick(r, signals)}}>y</i>`,
      ]),
    )
  }
  // SHADOWING: a parameter / local / nested declaration reusing a signal's
  // name. The inner name is NOT the signal — a codemod or pre-pass that
  // resolves scope wrongly rewrites it, and the rendered value changes.
  const shadowed = pick(r, signals)
  decls.push(
    pick(r, [
      `const shadowFn = (${shadowed}) => ${shadowed}() + 100`,
      `const shadowFn = (f) => { const ${shadowed} = f; return ${shadowed}() + 100 }`,
      `const shadowFn = (f) => { function ${shadowed}() { return f() + 100 } return ${shadowed}() }`,
      `const shadowFn = (f) => [f].map((${shadowed}) => ${shadowed}() + 100)[0]`,
      `const shadowFn = (f) => { try { throw f } catch (${shadowed}) { return ${shadowed}() + 100 } }`,
    ]),
  )
  children.push(`<i>{shadowFn(() => ${readables[0]})}</i>`)
  const title = pick(r, readables)
  const view = `export function View() {\n  return <div title={${title}}>${children.join('|')}</div>\n}`

  const effectPart =
    r() > 0.5 ? `effect(() => { void (${pick(r, readables)}) })\n` : ''

  const classic = `import { computed, effect, signal } from '@pyreon/reactivity'
const keep = (x) => x
${[...above, ...decls].join('\n')}
${effectPart}${view}
`
  return { classic, mutators }
}

const SEEDS = Math.max(1, Number((process.env as Record<string, string | undefined>).PYREON_FUZZ_SEEDS) || 40)

// The wall-clock backstop must EXCEED the work, and the work is linear in
// SEEDS. This honoured `PYREON_FUZZ_SEEDS` but kept vitest's 20s default, so the
// sweep the override exists for died on the clock and reported "test timed out"
// — a wall-clock kill that reads as an ORACLE failure, which is the most
// expensive way for a fuzz gate to fail. Derived from the same constant, and
// from the same 12ms/seed budget as `hydration-parity-fuzz`: measured here at
// ~1.4ms/seed (40 seeds 141ms, 120 seeds 254ms), so the budget carries the
// same ~7x headroom for a loaded CI runner.
const TIMEOUT_MS = Math.max(20_000, SEEDS * 12)

describe(`plain round-trip fuzz (${SEEDS} seeds)`, () => {
  it('codemodded programs behave byte-identically to their classic originals', { timeout: TIMEOUT_MS }, () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { classic, mutators } = generate(seed)
      const migrated = migrateToPlain(classic, `fuzz-${seed}.tsx`)
      // The grammar emits only convertible shapes — a decline is itself a bug.
      expect(migrated.declined, `seed ${seed} declined\n${classic}`).toEqual([])
      expect(migrated.code, `seed ${seed} did not convert\n${classic}`).not.toBeNull()

      type Mod = { View: unknown } & Record<string, () => void>
      const classicMod = compilePlainModule<Mod>(classic, ['View', ...mutators])
      const plainMod = compilePlainModule<Mod>(migrated.code!, ['View', ...mutators])

      const a = mountComponent(classicMod.exports.View)
      const b = mountComponent(plainMod.exports.View)
      const ctx = `seed ${seed}\n--- classic:\n${classic}\n--- migrated:\n${migrated.code}`
      expect(b.container.innerHTML, `initial render diverged: ${ctx}`).toBe(a.container.innerHTML)
      for (const name of mutators) {
        classicMod.exports[name]!()
        plainMod.exports[name]!()
        expect(b.container.innerHTML, `after ${name}(): ${ctx}`).toBe(a.container.innerHTML)
      }
      a.cleanup()
      b.cleanup()
    }
  })
})
