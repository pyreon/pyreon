/**
 * The Plain Mode pre-pass rewrites a read of a plain binding (`count` →
 * `count()`) in EVERY syntactic container, on both backends, byte-identically.
 *
 * Law 1 of the dialect: a read yields its value everywhere an expression is
 * evaluated. The pre-pass used to list the containers it entered (as the JSX
 * walk did before #5113), so a read in a destructuring default, a decorator, a
 * class field or static block, an enum initializer or a namespace stayed the
 * signal function — and the two backends disagreed on four containers.
 *
 * Every container of `_containers.ts` (the list the completeness check there
 * classifies against oxc-parser's `visitorKeys`) × two read shapes (a value
 * read and a JSX child) × module level / component body / inside a JSX child.
 * The output is parsed: every `count` must be the callee of `count()` (or its
 * own declaration). One exception, with a warning on both backends: a
 * `const enum` initializer must be a constant expression, so a call there would
 * be a type error and the read is left as written.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { transformPlain } from '../plain'
import { CONTAINERS } from './_containers'

type NativePlain = (
  code: string,
  filename: string,
  known: string[] | null,
) => { code: string; warnings: Array<{ message: string; line: number; column: number; code: string }> } | null

let nativePlain: NativePlain | null = null

try {
  const here = dirname(fileURLToPath(import.meta.url))
  const native = createRequire(import.meta.url)(join(here, '..', '..', 'native', 'pyreon-compiler.node')) as {
    transformPlain?: NativePlain
  }
  nativePlain = native.transformPlain ?? null
} catch {
  // JS-only run: the rewrite checks still run on the JS pre-pass.
}

const PRELUDE = `'use plain';\nimport { state } from '@pyreon/core/plain';\nlet count = state(0);\n`

const READS: Record<string, string> = { 'value read': 'g(count)', 'JSX child': '<p>{count}</p>' }

type Position = 'module' | 'component body' | 'jsx child'
const POSITIONS: Position[] = ['module', 'component body', 'jsx child']

function place(container: string, position: Position): string {
  if (position === 'module') return container
  if (position === 'component body') return `export function Host() {\n${container}\nreturn null\n}`
  return `export const Host = () => <section>{(() => {\n${container}\nreturn null\n})()}</section>`
}

/** Every `count` in `code` that is neither `count()` nor its declaration. */
function bareReads(code: string): number[] {
  const { program, errors } = parseSync('out.tsx', code)
  if (errors.length > 0) throw new Error(`output does not parse: ${errors[0]!.message}\n${code}`)
  const bare: number[] = []
  const visit = (node: unknown, parent: { type?: string; callee?: unknown; arguments?: unknown[]; id?: unknown } | null): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const c of node) visit(c, parent)
      return
    }
    const n = node as { type?: string; name?: string; start?: number }
    if (n.type === 'Identifier' && n.name === 'count') {
      const called = parent?.type === 'CallExpression' && parent.callee === node && parent.arguments?.length === 0
      const declared = parent?.type === 'VariableDeclarator' && parent.id === node
      if (!called && !declared) bare.push(n.start!)

      return
    }
    for (const v of Object.values(node)) if (v && typeof v === 'object') visit(v, node as never)
  }
  visit(program, null)

  return bare
}

function compile(src: string): { js: string; rs: string | null; jsWarnings: string[] } {
  const js = transformPlain(src, 'c.tsx')
  if (!js) throw new Error('[test] not a Plain Mode module')
  const rs = nativePlain ? nativePlain(src, 'c.tsx', null) : null

  return { js: js.code, rs: rs ? rs.code : null, jsWarnings: js.warnings.map((w) => w.message) }
}

describe('Plain Mode pre-pass — a read is rewritten in every container, on both backends', () => {
  for (const position of POSITIONS) {
    describe(position, () => {
      for (const c of CONTAINERS) {
        if (c.moduleOnly && position !== 'module') continue
        it(c.name, () => {
          for (const [shape, read] of Object.entries(READS)) {
            const src = PRELUDE + place(c.src.replace('@J@', read), position)
            const { js, rs } = compile(src)
            if (rs !== null) expect(rs, `${shape}: Rust ≡ JS`).toBe(js)
            expect(bareReads(js), `${shape}: a bare read remains\n${js}`).toEqual([])
          }
        })
      }
    })
  }
})

describe('Plain Mode pre-pass — a `const enum` initializer keeps the read, with a warning', () => {
  for (const src of ['const enum E { A = g(count) }', 'declare enum E { A = g(count) }', 'export const enum E { A = count }']) {
    it(src, () => {
      const { js, rs, jsWarnings } = compile(PRELUDE + src)
      if (rs !== null) expect(rs).toBe(js)
      expect(js).toContain(src.includes('g(count)') ? 'g(count)' : 'A = count')
      expect(jsWarnings.some((w) => w.includes('const enum'))).toBe(true)
      if (nativePlain) {
        const native = nativePlain(PRELUDE + src, 'c.tsx', null)!
        expect(native.warnings.map((w) => w.message)).toEqual(jsWarnings)
      }
    })
  }

  it('a regular enum rewrites the read; an enum member name shadows', () => {
    const { js } = compile(`${PRELUDE}enum E { A = g(count) }\nenum F { count = 1, B = count + 1 }`)
    expect(js).toContain('A = g(count())')
    expect(js).toContain('B = count + 1')
  })
})

describe('Plain Mode pre-pass — scope and props defaults', () => {
  it('a destructured props default is rewritten, with the other props in scope', () => {
    const { js, rs } = compile(`${PRELUDE}export function Card({ a, size = a + count }) { return <i>{size}</i> }`)
    if (rs !== null) expect(rs).toBe(js)
    expect(js).toContain('(props.size ?? (props.a + count()))')
  })

  it('a pattern default sees the pattern’s own names, not outer state', () => {
    const { js, rs } = compile(`${PRELUDE}const { count: c, d = c } = o; let x; ({ x = count } = o)`)
    if (rs !== null) expect(rs).toBe(js)
    expect(js).toContain('d = c }')
    expect(js).toContain('x = count() }')
  })

  it('a namespace-local declaration shadows inside the namespace only', () => {
    const { js, rs } = compile(`${PRELUDE}namespace N { const count = 1; g(count) }\ng(count)`)
    if (rs !== null) expect(rs).toBe(js)
    expect(js).toContain('namespace N { const count = 1; g(count) }')
    expect(js).toContain('\ng(count())')
  })
})
