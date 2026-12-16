// Every edge a value crosses into a typed slot takes ONE decision (`fits` in type-unify.ts): the value lowers when the
// slot holds it with no conversion the emitters do not make, and an unknown type fits nothing. The cells are
// GENERATED over value kind × slot kind × edge, so the next gap is found here and not by a reviewer:
//
//   value:  an int literal · an int expression · a fraction literal · a fraction expression · a string · a boolean ·
//           null · an empty array · an int array · a fraction array
//   slot:   an int · a fraction · a string · a boolean · an int array (each set up by a value of that kind)
//   edge:   a second `return` · a write to a nil-initialised local · a property write · an element write · a `push` ·
//           an argument to a typed parameter
//
// A cell TypeScript rejects (a property, element, push or argument of another type) is left out: it is not a
// program. Each cell is compiled on its own; a cell the build WARNS about by one of its own names is excused. Every
// other cell runs as JavaScript and through PMTC with the real swiftc / kotlinc, together in one program, and must
// give the web's result. A value of the slot's own kind is never warned away.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'

type Ts = 'number' | 'string' | 'boolean' | 'null' | 'number[]' | 'never[]'

interface Value {
  readonly id: string
  readonly expr: string
  readonly ts: Ts
  /** The slot kind this value is OF (a value of the slot's own kind must lower). */
  readonly kind: string
}

const VALUES: readonly Value[] = [
  { id: 'il', expr: '2', ts: 'number', kind: 'int' },
  { id: 'ie', expr: 'n', ts: 'number', kind: 'int' },
  { id: 'dl', expr: '2.5', ts: 'number', kind: 'dbl' },
  { id: 'de', expr: '(n / 4)', ts: 'number', kind: 'dbl' },
  { id: 's', expr: "'s'", ts: 'string', kind: 'str' },
  { id: 'b', expr: 'true', ts: 'boolean', kind: 'bool' },
  { id: 'nil', expr: 'null', ts: 'null', kind: 'nil' },
  { id: 'ea', expr: '[]', ts: 'never[]', kind: 'arr' },
  { id: 'ia', expr: '[1, n]', ts: 'number[]', kind: 'arr' },
  { id: 'da', expr: '[n / 4]', ts: 'number[]', kind: 'dbl-arr' },
]

interface Slot {
  readonly id: string
  readonly sample: string
  readonly ts: Ts
  /** The value read back as a string, given an expression of the slot's (or the value's) type. */
  readonly show: (x: string, nil: boolean) => string
}

// A result that may be nil (a `null` value, or a nil-initialised local) is read with a fallback of the slot's type.
const showScalar =
  (fallback: string) =>
  (x: string, nil: boolean): string =>
    nil ? `String(${x} ?? ${fallback})` : `String(${x})`
const showArray = (x: string, nil: boolean): string => (nil ? `String((${x} ?? [0]).length)` : `String(${x}.length)`)

const SLOTS: readonly Slot[] = [
  { id: 'int', sample: '1', ts: 'number', show: showScalar('7') },
  { id: 'dbl', sample: '0.5', ts: 'number', show: showScalar('7.5') },
  { id: 'str', sample: "'a'", ts: 'string', show: showScalar("'none'") },
  { id: 'bool', sample: 'false', ts: 'boolean', show: showScalar('true') },
  { id: 'arr', sample: '[1]', ts: 'number[]', show: showArray },
]

/** Whether TypeScript accepts the value where the slot's type is declared. */
function assignable(v: Value, s: Slot): boolean {
  if (v.ts === s.ts) return true

  return v.ts === 'never[]' && s.ts === 'number[]'
}

/** Whether the read of a result works for both the value and the slot (an array is read by its length). */
function readable(v: Value, s: Slot): boolean {
  const array = (t: Ts): boolean => t === 'number[]' || t === 'never[]'

  return v.ts === 'null' || array(v.ts) === array(s.ts)
}

interface Edge {
  readonly id: string
  /** Whether only a value TypeScript accepts in the slot makes a program here. */
  readonly typed: boolean
  readonly helper: (k: number, v: Value, s: Slot) => string
}

const EDGES: readonly Edge[] = [
  {
    id: 'return',
    typed: false,
    helper: (k, v, s) => `function g${k}(n: number) { if (n > 1) return ${v.expr}; return ${s.sample} }`,
  },
  {
    id: 'nil_local',
    typed: false,
    helper: (k, v, s) => `function g${k}(n: number) { let u${k} = undefined; u${k} = ${s.sample}; if (n > 1) u${k} = ${v.expr}; return u${k} }`,
  },
  {
    id: 'property',
    typed: true,
    helper: (k, v, s) => `function g${k}(n: number) { const o${k} = { v: ${s.sample} }; if (n > 1) o${k}.v = ${v.expr}; return o${k}.v }`,
  },
  {
    id: 'element',
    typed: true,
    helper: (k, v, s) => `function g${k}(n: number) { const xs${k} = [${s.sample}]; if (n > 1) xs${k}[0] = ${v.expr}; return xs${k}[0] }`,
  },
  {
    id: 'push',
    typed: true,
    helper: (k, v, s) => `function g${k}(n: number) { const xs${k} = [${s.sample}]; if (n > 1) xs${k}.push(${v.expr}); return xs${k}[xs${k}.length - 1] }`,
  },
  {
    id: 'argument',
    typed: true,
    helper: (k, v, s) => `function h${k}(x${k}: ${s.ts}) { return x${k} }\nfunction g${k}(n: number) { return n > 1 ? h${k}(${v.expr}) : h${k}(${s.sample}) }`,
  },
]

interface Cell {
  readonly name: string
  readonly source: string
  readonly own: readonly string[]
  /** The value is of the slot's own kind: it must lower. */
  readonly own_kind: boolean
}

export const CELLS: Cell[] = []
let k = 0
for (const e of EDGES) {
  for (const s of SLOTS) {
    for (const v of VALUES) {
      if (e.typed && !assignable(v, s)) continue
      if (!readable(v, s)) continue
      const name = `c_fit_${e.id}_${v.id}_${s.id}`
      const nil = v.ts === 'null' || e.id === 'nil_local'
      CELLS.push({
        name,
        source: `${e.helper(k, v, s)}\nexport function ${name}(): string { return ${s.show(`g${k}(0)`, nil)} + ',' + ${s.show(`g${k}(2)`, nil)} }`,
        own: [`g${k}`, `h${k}`, `u${k}`, `o${k}`, `xs${k}`, `x${k}`],
        // `u = []` types no nil local (TypeScript narrows `u` after it, Swift keeps the optional): it is named.
        own_kind: (v.kind === s.id || (v.kind === 'arr' && s.id === 'arr')) && !(e.id === 'nil_local' && v.id === 'ea'),
      })
      k++
    }
  }
}

function excused(cell: Cell, target: 'swift' | 'kotlin'): boolean {
  const { warnings } = emitCorpus(cell.source, target)

  return warnings.some((w) => cell.own.some((id) => new RegExp(`\\b${id}\\b`).test(w)))
}

describe('a value crossing into a typed slot: the web result, or a warning naming it', () => {
  const corpus = (target: 'swift' | 'kotlin'): { src: string; warned: string[] } => {
    const warned = CELLS.filter((c) => excused(c, target)).map((c) => c.name)

    return { src: CELLS.filter((c) => !warned.includes(c.name)).map((c) => c.source).join('\n'), warned }
  }

  it('lowers a value of the slot\'s own kind at every edge', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const { warned } = corpus(target)
      expect(CELLS.filter((c) => c.own_kind && warned.includes(c.name)).map((c) => c.name), target).toEqual([])
    }
  })

  it.runIf(canRunSwift())('Swift: every cell not warned gives the web result', () => {
    const { src } = corpus('swift')
    expect(mismatches(caseNames(src), runWeb(src), runSwift(src))).toEqual([])
  }, 900_000)

  it.runIf(canRunKotlinLite())('Kotlin: every cell not warned gives the web result', () => {
    const { src } = corpus('kotlin')
    expect(mismatches(caseNames(src), runWeb(src), runKotlinLite(src))).toEqual([])
  }, 900_000)
})
