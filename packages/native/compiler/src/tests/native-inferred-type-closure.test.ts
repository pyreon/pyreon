// CLOSURE of the "an inferred type taken from the first evidence" class: a return type, a local's type or a struct's
// type the compiler INFERS is used only when every return, write and field value fits it; otherwise the build names
// the helper or the local. Before, the first piece of evidence decided and the rest was never checked: a helper
// declared `-> String` returned an `Int` on its other path, `u = 1; u = 'x'` declared `u` an `Int`, `{ id: v }` with a
// string `v` became `Row { id: number }`, and a struct copied before a property write kept the old value on iOS.
// Fixing the listed cases one by one would not find the next, so the cells are GENERATED:
//
//   return form:  two returns (`if (n > 1) return A; return B`) · two returned literals (`{ v: A }` / `{ v: B }`) ·
//                 a nil local written twice (`let u = undefined; u = B; if (n > 1) u = A`) · a literal local written
//                 through a property (`o.v = B`), read directly, through a copied binding, or through an array element
//                 · a literal returned where a declared struct `{ v: A-typed; w?: string }` accepts its field NAMES
//   value pair:   same string · same int · int and double · string and number · boolean and string · value and null
//
// A form whose source TypeScript rejects (a property write of another type) is left out: it is not a program.
// Each cell is compiled on its own; a cell the build WARNS about by its own names is excused. Every other cell runs as
// JavaScript and through PMTC with the real swiftc / kotlinc, together in one program, and must give the web's result.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'

interface Pair {
  readonly id: string
  readonly a: string
  readonly b: string
  /** The TypeScript type of `a`, for the declared struct of the `declared` form. */
  readonly aType: string
  /** Whether `b` is assignable to a property typed by `a` (`o.v = b` compiles as TypeScript). */
  readonly assignable: boolean
  /** A value of `a`'s type, read in place of a nil (`?? fallback`). */
  readonly fallback: string
}

const PAIRS: readonly Pair[] = [
  { id: 'ss', a: "'x'", b: "'y'", aType: 'string', assignable: true, fallback: "'z'" },
  { id: 'ii', a: '1', b: '2', aType: 'number', assignable: true, fallback: '0' },
  { id: 'id', a: '1', b: '2.5', aType: 'number', assignable: true, fallback: '0' },
  { id: 'sn', a: "'x'", b: '7', aType: 'string', assignable: false, fallback: "'z'" },
  { id: 'bs', a: 'true', b: "'y'", aType: 'boolean', assignable: false, fallback: 'false' },
  { id: 'vn', a: "'x'", b: 'null', aType: 'string', assignable: false, fallback: "'none'" },
]

interface Form {
  readonly id: string
  readonly needsAssignable: boolean
  /** The helper (and any declaration it needs) for cell `k`; the helper is `g<k>(n: number)`. */
  readonly helper: (k: number, p: Pair) => string
  /** The expression of the helper's result the case renders (`g<k>(n)` or a field of it). */
  readonly read: (k: number, n: number) => string
}

const FORMS: readonly Form[] = [
  {
    id: 'returns',
    needsAssignable: false,
    helper: (k, p) => `function g${k}(n: number) { if (n > 1) return ${p.a}; return ${p.b} }`,
    read: (k, n) => `g${k}(${n})`,
  },
  {
    id: 'literals',
    needsAssignable: false,
    helper: (k, p) => `function g${k}(n: number) { if (n > 1) return { v: ${p.a} }; return { v: ${p.b} } }`,
    read: (k, n) => `g${k}(${n}).v`,
  },
  {
    id: 'nil-local',
    needsAssignable: false,
    helper: (k, p) => `function g${k}(n: number) { let u${k} = undefined; u${k} = ${p.b}; if (n > 1) u${k} = ${p.a}; return u${k} }`,
    read: (k, n) => `g${k}(${n})`,
  },
  {
    id: 'write',
    needsAssignable: true,
    helper: (k, p) => `function g${k}(n: number) { const o${k} = { v: ${p.a} }; if (n > 1) o${k}.v = ${p.b}; return o${k}.v }`,
    read: (k, n) => `g${k}(${n})`,
  },
  {
    id: 'write-copied',
    needsAssignable: true,
    helper: (k, p) =>
      `function g${k}(n: number) { const o${k} = { v: ${p.a} }; const p${k} = o${k}; if (n > 1) o${k}.v = ${p.b}; return p${k}.v }`,
    read: (k, n) => `g${k}(${n})`,
  },
  {
    id: 'write-element',
    needsAssignable: true,
    helper: (k, p) =>
      `function g${k}(n: number) { const o${k} = { v: ${p.a} }; const xs${k} = [o${k}]; if (n > 1) o${k}.v = ${p.b}; return xs${k}[0].v }`,
    read: (k, n) => `g${k}(${n})`,
  },
  {
    id: 'declared',
    needsAssignable: false,
    helper: (k, p) => `export interface D${k} { v: ${p.aType}; w?: string }\nfunction g${k}(n: number) { return { v: ${p.b} } }`,
    read: (k, n) => `g${k}(${n}).v`,
  },
]

interface Cell {
  readonly k: number
  readonly name: string
  readonly source: string
  /** The identifiers a warning names to excuse this cell. */
  readonly own: readonly string[]
}

const CELLS: readonly Cell[] = FORMS.flatMap((form) =>
  PAIRS.filter((p) => !form.needsAssignable || p.assignable).map((p) => ({ form, p })),
).map(({ form, p }, k) => {
  // A result that may be nil (a nil local, a pair with `null`) is read with a fallback of its own type.
  const nil = form.id === 'nil-local' || p.id === 'vn'
  const show = (n: number): string => (nil ? `String(${form.read(k, n)} ?? ${p.fallback})` : `String(${form.read(k, n)})`)
  const name = `c_${form.id.replace(/-/g, '_')}_${p.id}`

  return {
    k,
    name,
    source: `${form.helper(k, p)}\nexport function ${name}(): string { return ${show(0)} + ',' + ${show(2)} }`,
    own: [`g${k}`, `u${k}`, `o${k}`, `p${k}`, `xs${k}`, `D${k}`],
  }
})

/** A cell is excused on a target when building it alone warns about one of its own names. */
function excused(cell: Cell, target: 'swift' | 'kotlin'): boolean {
  const { warnings } = emitCorpus(cell.source, target)

  return warnings.some((w) => cell.own.some((id) => new RegExp(`\\b${id}\\b`).test(w)))
}

describe('an inferred type fits all of its evidence, or the build names it', () => {
  const corpus = (target: 'swift' | 'kotlin'): { src: string; warned: string[] } => {
    const warned = CELLS.filter((c) => excused(c, target)).map((c) => c.name)

    return { src: CELLS.filter((c) => !warned.includes(c.name)).map((c) => c.source).join('\n'), warned }
  }

  it('warns about exactly the cells whose evidence does not fit one type', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      // Mixed value types have no native type, a copy taken before a write reads a stale struct on iOS, a fraction
      // written into the integer property a literal built is named, and so is a bare `null` field. A helper whose
      // final return is `null` is still read as a component (and its dropped `if` named). The cells that fit (same
      // type, an int with a double, a value with a nil local) are lowered, never warned away.
      expect(corpus(target).warned.sort(), target).toEqual(
        [
          'c_returns_sn',
          'c_returns_bs',
          'c_returns_vn',
          'c_literals_sn',
          'c_literals_bs',
          'c_literals_vn',
          'c_nil_local_sn',
          'c_nil_local_bs',
          'c_write_id',
          'c_write_copied_ss',
          'c_write_copied_ii',
          'c_write_copied_id',
          'c_write_element_ss',
          'c_write_element_ii',
          'c_write_element_id',
          'c_declared_vn',
        ].sort(),
      )
    }
  })

  it.runIf(canRunSwift())('Swift: every cell not warned gives the web result', () => {
    const { src } = corpus('swift')
    expect(mismatches(caseNames(src), runWeb(src), runSwift(src))).toEqual([])
  }, 600_000)

  it.runIf(canRunKotlinLite())('Kotlin: every cell not warned gives the web result', () => {
    const { src } = corpus('kotlin')
    expect(mismatches(caseNames(src), runWeb(src), runKotlinLite(src))).toEqual([])
  }, 600_000)
})
