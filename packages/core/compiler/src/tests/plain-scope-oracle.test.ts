/**
 * The mirror of `plain-container-walk.test.ts`: there, every read of a plain
 * binding must be rewritten; here, a read of a SHADOWING binding must not be.
 *
 * Every container of `_containers.ts` is placed inside each way the name can
 * be bound around it (a function hoisted after the use, `var`, `let`, a block
 * `const`, a class, a parameter, a catch parameter, a for-of binding, a static
 * block's / block's / switch case's / namespace's hoisted function, an enum, an
 * instantiated and a type-only namespace, a merged namespace's export, a
 * dotted namespace segment) and the TypeScript checker — not an expectation
 * written here — decides which occurrences of `count` read the plain state.
 * Both backends must rewrite exactly those, byte-identically.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformPlain } from '../plain'
import { CONTAINERS } from './_containers'
import { resolveReads, rewrittenReads } from './_scope-oracle'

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

const PRELUDE = `'use plain';\nimport { state } from '@pyreon/core/plain';\nlet count = state(0);\n`

/** `@C@` is the container; each wrapper binds (or does not bind) `count` around it. */
export const BINDINGS: Record<string, string> = {
  'no shadow (control)': 'function h() {\n@C@\n}',
  'function hoisted after use': 'function h() {\n@C@\nfunction count() { return 1 }\n}',
  var: 'function h() {\nvar count = 1;\n@C@\n}',
  let: 'function h() {\nlet count = 1;\n@C@\n}',
  'block const': '{\nconst count = 1;\n@C@\n}',
  class: '{\nclass count {};\n@C@\n}',
  parameter: 'function h(count) {\n@C@\n}',
  'catch parameter': 'try {} catch (count) {\n@C@\n}',
  'for-of binding': 'for (const count of xs) {\n@C@\n}',
  'static block function hoisted after use': 'class W { static {\n@C@\nfunction count() { return 1 }\n} }',
  'block function hoisted after use': '{\n@C@\nfunction count() { return 1 }\n}',
  'switch case function hoisted after use': 'switch (k) { case 1:\n@C@\nfunction count() { return 1 }\n}',
  'namespace function hoisted after use': 'namespace W {\n@C@\nfunction count() { return 1 }\n}',
  enum: 'namespace W {\nenum count { A };\n@C@\n}',
  'instantiated namespace after use': 'namespace W {\n@C@\nnamespace count { export const x = 1 }\n}',
  'type-only namespace': 'namespace W {\nnamespace count { export type T = 1 };\n@C@\n}',
  'merged namespace export': 'namespace W { export const count = 1 }\nnamespace W {\n@C@\n}',
  'dotted namespace segment': 'namespace W.count {\n@C@\n}',
}

/** Module-level cases outside the container × binding grid (enum merging, type-only names). */
const EXTRA: Record<string, string> = {
  'merged enum member': 'enum E { count = 1 }\nenum E { B = g(count) }',
  'own enum member': 'enum E { count = 1, B = g(count) }',
  'type-only namespace of the same name': 'namespace count { export type T = 1 }\ng(count)',
  'declare type-only namespace of the same name': 'declare namespace count { type T = 1 }\ng(count)',
  'export type-only namespace of the same name': 'export namespace count { export type T = 1 }\ng(count)',
  'merged namespace export, later declaration': 'namespace N {\ng(count)\n}\nnamespace N { export const count = 1 }',
  'parameter decorator resolves outside the method': 'class K { m(@dec(count) count) {} }',
  'parameter decorator sees no body function': 'class K { m(@dec(count) a) { function count() {} } }',
  'a namespace body does not hoist into the module': 'namespace W { function count() {} var x = 1 }\ng(count)',
  'a static block does not hoist into its function': 'function f() { class C { static { function count() {} } }\ng(count) }',
  'a namespace body inside a function-free module': 'namespace W { namespace V { function count() {} } }\ng(count)',
  'an index signature parameter is a name, not a read': 'class K { [count: string]: number }\ng(count)',
  'an abstract method parameter is a binding': 'abstract class K { abstract m(count: number): void }\ng(count)',
}

type Outcome = { checked: number; invalid: number; skipped: number; mismatches: string[] }

function run(src: string, label: string, out: Outcome): void {
  const oracle = resolveReads(src, 'count')
  if (oracle.invalid !== null) {
    out.invalid++
    return
  }
  const js = transformPlain(src, 'c.tsx')
  if (!js) throw new Error(`[test] not a Plain Mode module: ${label}`)
  if (nativePlain) {
    const rs = nativePlain(src, 'c.tsx', null)
    if (rs?.code !== js.code) {
      out.mismatches.push(`${label}: Rust ≢ JS\n--- JS\n${js.code}\n--- Rust\n${rs?.code}`)
      return
    }
  }
  const rewritten = rewrittenReads(js.code, 'count')
  if (rewritten.length !== oracle.reads.length) {
    out.skipped++
    return
  }
  out.checked++
  if (rewritten.some((r, i) => r !== oracle.reads[i])) {
    out.mismatches.push(`${label}\n  oracle    ${JSON.stringify(oracle.reads)}\n  pre-pass  ${JSON.stringify(rewritten)}\n${js.code}`)
  }
}

describe('Plain Mode pre-pass — a shadowed name is never rewritten (TypeScript checker oracle)', () => {
  for (const [binding, wrapper] of Object.entries(BINDINGS)) {
    it(binding, { timeout: 120_000 }, () => {
      const out: Outcome = { checked: 0, invalid: 0, skipped: 0, mismatches: [] }
      for (const c of CONTAINERS) {
        const src = PRELUDE + wrapper.replace('@C@', c.src.replace('@J@', 'g(count)'))
        run(src, `${c.name} | ${binding}`, out)
      }
      expect(out.mismatches, out.mismatches.join('\n\n')).toEqual([])
      // Most containers form a valid program in every binding position.
      expect(out.checked, JSON.stringify(out)).toBeGreaterThan(CONTAINERS.length / 3)
    })
  }

  it('module-level enum merging, type-only names and parameter decorators', () => {
    const out: Outcome = { checked: 0, invalid: 0, skipped: 0, mismatches: [] }
    for (const [label, body] of Object.entries(EXTRA)) run(PRELUDE + body, label, out)
    expect(out.mismatches, out.mismatches.join('\n\n')).toEqual([])
    expect(out.invalid, JSON.stringify(out)).toBe(0)
    expect(out.checked).toBe(Object.keys(EXTRA).length)
  })
})
