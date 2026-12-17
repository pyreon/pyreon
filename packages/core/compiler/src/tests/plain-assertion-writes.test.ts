/**
 * Issue #5149, on both backends, byte-identically:
 *
 * 1. A write through a TypeScript wrapper (`as`, `!`, `satisfies`, `<T>`) or
 *    parentheses, in any nesting, is a write to the signal — for `=`,
 *    compound and logical assignment, `++` / `--` and destructuring targets.
 *    The pre-pass treated `(count as any) = 1` as a READ and emitted
 *    `(count() as any) = 1`, which does not parse; `(<any>count) = 1`
 *    overwrote the variable holding the signal; `(count) = 1` lost a
 *    parenthesis. Where the bare form is not rewritten (a for-in / for-of
 *    head, imported state), the wrapped form is not either, with the same
 *    warning.
 * 2. A parameter default does not see the body's own `var` / function names:
 *    `function f(a = count) { var count = 1; return a }` reads the state.
 *
 * The TypeScript-checker oracle covers both classes over every container
 * (`plain-scope-oracle.test.ts`); this file pins the exact output.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformPlain } from '../plain'

type Result = { code: string; warnings: Array<{ message: string; line: number; column: number }> } | null
type NativePlain = (code: string, filename: string, known: string[] | null) => Result

let nativePlain: NativePlain | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  nativePlain =
    (createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as { transformPlain?: NativePlain })
      .transformPlain ?? null
} catch {
  // JS-only run: the JS pre-pass is still checked.
}

const LOCAL = `'use plain'\nimport { state } from '@pyreon/core/plain'\nlet count = state(0);\n`
const IMPORTED = `'use plain'\nimport { count } from './store';\n`

/** The output after the prelude's lines, and the warnings — identical on both backends. */
function run(body: string, file = 'c.tsx', imported = false): { out: string; warnings: string[] } {
  const src = (imported ? IMPORTED : LOCAL) + body
  const known = imported ? ['count'] : null
  const js = transformPlain(src, file, known ? { knownSignals: known } : {})
  if (!js) throw new Error('[test] not a Plain Mode module')
  if (nativePlain) {
    const rs = nativePlain(src, file, known)
    expect(rs?.code).toBe(js.code)
    expect(rs?.warnings.map((w) => w.message)).toEqual(js.warnings.map((w) => w.message))
  }
  const skip = imported ? 2 : 3

  return { out: js.code.split('\n').slice(skip).join('\n'), warnings: js.warnings.map((w) => w.message) }
}

describe('#5149 — a write through any wrapper is a write to the signal', () => {
  const cases: Array<[string, string, string, string?]> = [
    ['as', '(count as any) = 1', 'count.set(1)'],
    ['non-null', 'count! = 1', 'count.set(1)'],
    ['satisfies', '(count satisfies number) = 1', 'count.set(1)'],
    ['angle assertion (.ts)', '(<any>count) = 1', 'count.set(1)', 'c.ts'],
    ['parentheses', '(count) = 1', 'count.set(1)'],
    ['double parentheses', '((count)) = 1', 'count.set(1)'],
    ['nested wrappers', '((((count as any)!) satisfies number)) = 1', 'count.set(1)'],
    ['nested angle assertion (.ts)', '(<any>(count as number)!) = 1', 'count.set(1)', 'c.ts'],
    ['compound', '(count as any) += 2', 'count.set(count() + (2))'],
    ['logical', '(count! as any) ||= 2', 'count() || count.set(2)'],
    ['value used', 'g((count as any) = 1)', 'g((count.set(1), count()))'],
    ['postfix', '(count as any)++', 'count.set(count() + 1)'],
    ['prefix', '--count!', 'count.set(count() - 1)'],
    ['prefix, parentheses (a write on main already)', '++(count)', 'count.set(count() + 1)'],
    ['postfix, value used', 'g((count!)++)', 'g(((__v) => (count.set(__v + 1), __v))(count()))'],
    ['postfix angle assertion (.ts)', 'g((<number>count)--)', 'g(((__v) => (count.set(__v - 1), __v))(count()))', 'c.ts'],
    [
      'array destructuring',
      '[(count as any)] = [1]',
      '((__plainDv0) => { let __plainD0_0 = count.peek(); ([(__plainD0_0 as any)] = __plainDv0); count.set(__plainD0_0); return __plainDv0 })([1])',
    ],
    [
      'array destructuring default',
      '[count! = 5] = []',
      '((__plainDv0) => { let __plainD0_0 = count.peek(); ([__plainD0_0! = 5] = __plainDv0); count.set(__plainD0_0); return __plainDv0 })([])',
    ],
    [
      'array rest',
      '[...count!] = []',
      '((__plainDv0) => { let __plainD0_0 = count.peek(); ([...__plainD0_0!] = __plainDv0); count.set(__plainD0_0); return __plainDv0 })([])',
    ],
    [
      'object destructuring',
      '({ a: (count satisfies number) } = { a: 1 })',
      '(((__plainDv0) => { let __plainD0_0 = count.peek(); ({ a: (__plainD0_0 satisfies number) } = __plainDv0); count.set(__plainD0_0); return __plainDv0 })({ a: 1 }))',
    ],
    [
      'object destructuring default',
      '({ count: (count as number) = 2 } = {})',
      '(((__plainDv0) => { let __plainD0_0 = count.peek(); ({ count: (__plainD0_0 as number) = 2 } = __plainDv0); count.set(__plainD0_0); return __plainDv0 })({}))',
    ],
  ]
  for (const [label, body, expected, file] of cases) {
    it(label, () => {
      const { out, warnings } = run(body, file)
      expect(out).toBe(expected)
      expect(warnings).toEqual([])
    })
  }

  it('a member write through a wrapper stays a member write', () => {
    expect(run('(o as any).count = 1').out).toBe('(o as any).count = 1')
  })

  it('a shadowing binding is written as before, wrapped or not', () => {
    expect(run('function h(count) { (count as any) = 1; count!++; [count!] = [2] }').out).toBe(
      'function h(count) { (count as any) = 1; count!++; [count!] = [2] }',
    )
  })

  it('a for-in / for-of head is not rewritten, wrapped or not, with the same warning', () => {
    const bare = run('for (count of xs) {}')
    expect(bare.warnings).toHaveLength(1)
    for (const head of ['(count as any)', 'count!', '(count satisfies number)', '(count)']) {
      const wrapped = run(`for (${head} of xs) {}`)
      expect(wrapped.out).toBe(`for (${head} of xs) {}`)
      expect(wrapped.warnings).toEqual(bare.warnings)
    }
  })

  it('imported state is read-only: a wrapped write warns as a bare one does', () => {
    for (const [bare, wrapped] of [
      ['count = 1', '(count as any) = 1'],
      ['count++', 'count!++'],
      ['[count] = [1]', '[(count as any)] = [1]'],
    ] as const) {
      const b = run(bare, 'c.tsx', true)
      const w = run(wrapped, 'c.tsx', true)
      expect(b.warnings).toHaveLength(1)
      expect(w.warnings).toEqual(b.warnings)
      expect(w.out).toBe(wrapped)
    }
  })

  it('a read through an angle assertion is a read (.ts)', () => {
    expect(run('g(<any>count, (<number>count) + 1)', 'c.ts').out).toBe('g(<any>count(), (<number>count()) + 1)')
  })
})

describe('#5149 — a parameter default does not see the body’s own names', () => {
  const cases: Array<[string, string, string]> = [
    ['body var', 'function f(a = count) { var count = 1; return a }', 'function f(a = count()) { var count = 1; return a }'],
    ['body function', 'function f(a = count) { function count() {} return a }', 'function f(a = count()) { function count() {} return a }'],
    ['closure in a default', 'function f(a = () => count) { var count = 1; return a }', 'function f(a = () => count()) { var count = 1; return a }'],
    ['arrow', 'const f = (a = count) => { var count = 1; return a }', 'const f = (a = count()) => { var count = 1; return a }'],
    ['method', 'class K { m(a = count) { var count = 1; return a } }', 'class K { m(a = count()) { var count = 1; return a } }'],
    ['destructured parameter', 'function f({ a = count }) { var count = 1; return a }', 'function f({ a = count() }) { var count = 1; return a }'],
    ['the body still sees its var', 'function f(a = count) { g(count); var count = 1 }', 'function f(a = count()) { g(count); var count = 1 }'],
    ['an earlier parameter still shadows', 'function f(count, a = count) { var x = 1 }', 'function f(count, a = count) { var x = 1 }'],
  ]
  for (const [label, body, expected] of cases) {
    it(label, () => {
      expect(run(body).out).toBe(expected)
    })
  }
})
