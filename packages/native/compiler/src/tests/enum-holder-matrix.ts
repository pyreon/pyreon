/**
 * The #4972 compatibility matrix: every way a string-literal union value is HELD × every way it is USED, for a union
 * of plain identifiers and for one whose values need a renamed case (`'list-view'`, `'v1.0'`).
 *
 * A union is an enum natively, but a binding annotated with it (`const m: U = 'x'`) is the String it always was: an
 * enum-typed position (a parameter, prop, struct field, `.set`, a return, a default) turns a String into the case, and
 * every String position reads an enum's raw value. So each cell must compile and print what the web prints, whatever
 * holds the value. Shared by `native-enum-holder-matrix.test.ts`; also handy to run against another compiler by hand.
 */

export interface MatrixUnion {
  key: string
  /** The two values, the second one is the value every holder holds. */
  a: string
  b: string
}

export const UNIONS: readonly MatrixUnion[] = [
  { key: 'plain', a: 'grid', b: 'list' },
  { key: 'renamed', a: 'list-view', b: 'v1.0' },
]

const lit = (v: string): string => `'${v}'`

/**
 * A USE of the held value `M` (an expression of the union type): statements ending in a `return` of a string. `u` is
 * the union's name. Each needs only the declarations `header` provides.
 */
export const POSITIONS: Record<string, (M: string, u: MatrixUnion, U: string) => string> = {
  concat: (M) => `return '<' + ${M} + '>'`,
  template: (M) => `return \`[\${${M}}]\``,
  stringParam: (M) => `return send(${M})`,
  optionalStringParam: (M) => `return opt(${M})`,
  includes: (M, u) => `const tags: string[] = [${lit(u.b)}, 'x']\n  return tags.includes(${M}) ? 'y' : 'n'`,
  indexOf: (M, u) => `const tags: string[] = ['x', ${lit(u.b)}]\n  return String(tags.indexOf(${M}))`,
  mapGet: (M, u) => `const mp = new Map<string, number>([[${lit(u.b)}, 3]])\n  return String(mp.get(${M}) ?? 0)`,
  setHas: (M, u) => `const st = new Set<string>([${lit(u.b)}])\n  return st.has(${M}) ? 'y' : 'n'`,
  ternaryWithString: (M) => `return pad === '' ? ${M} : pad`,
  orFallback: (M) => `return ${M} || 'none'`,
  mixedJoin: (M) => `return [${M}, 'x'].join(',')`,
  compareConst: (M) => `return ${M} === SECOND ? 'eq' : 'ne'`,
  compareLiteral: (M, u) => `return ${M} === ${lit(u.a)} ? 'first' : 'other'`,
  switch: (M, u) => `switch (${M}) {\n    case ${lit(u.a)}:\n      return 'A'\n    case ${lit(u.b)}:\n      return 'B'\n  }\n  return '?'`,
  stringify: (M) => `return JSON.stringify(${M})`,
  stringifyField: (M) => `return JSON.stringify({ m: ${M} })`,
  enumParam: (M) => `return show(${M})`,
  enumReturn: (M) => `return 'r=' + echo(${M})`,
  stringReturnedAsEnum: (M) => `return 'b=' + back(${M})`,
  structField: (M, _u, U) => `const box: Box = { f${U}: ${M} }\n  return 'f=' + box.f${U}`,
  startsWith: (M, u) => `return ${M}.startsWith(${lit(u.b.slice(0, 2))}) ? 'y' : 'n'`,
  split: (M) => `return ${M}.split('-').join('+')`,
  length: (M) => `return String(${M}.length)`,
  recordStringKey: (M, u) => `const r: Record<string, number> = { ${lit(u.a)}: 1, ${lit(u.b)}: 2 }\n  return String(r[${M}] ?? -1)`,
  recordUnionKey: (M, u, U) => `const r: Record<${U}, number> = { ${lit(u.a)}: 1, ${lit(u.b)}: 2 }\n  return String(r[${M}])`,
  stringBinding: (M) => `const s: string = ${M}\n  return s`,
}

/** How the value is HELD before the position uses it: the statements, and the expression `M` that reads it. */
export const HOLDERS: Record<string, (u: MatrixUnion, U: string) => { pre: string; M: string; param?: true }> = {
  const: (u, U) => ({ pre: `const m: ${U} = ${lit(u.b)}`, M: 'm' }),
  letReassigned: (u, U) => ({ pre: `let m: ${U} = ${lit(u.a)}\n  if (pad === '') m = ${lit(u.b)}`, M: 'm' }),
  param: () => ({ pre: '', M: 'm', param: true }),
  structField: (u, U) => ({ pre: `const holder: Box = { f${U}: ${lit(u.b)} }`, M: `holder.f${U}` }),
}

/** The per-union declarations every position may use (`U` is the union's alias name). */
export function header(u: MatrixUnion, U: string): string {
  return [
    `type ${U} = ${lit(u.a)} | ${lit(u.b)}`,
    // A field name of its own per union: two structs of one shape are told apart by their fields alone.
    `type Box${U} = { f${U}: ${U} }`,
    `const SECOND_${U} = ${lit(u.b)}`,
    `function show${U}(x: ${U}): string { return 'v=' + x }`,
    `function echo${U}(x: ${U}): ${U} { return x }`,
    // A String returned from a function declared to return the union: the return position converts it.
    `function back${U}(s: string): ${U} {\n  const r: ${U} = s as ${U}\n  return r\n}`,
    `function dflt${U}(x: ${U} = ${lit(u.b)}): string { return 'd=' + x }`,
  ].join('\n')
}

/** The corpus: one `c_<union>_<holder>_<position>()` per cell, plus a default-parameter cell per union. */
export function matrixCorpus(skip: ReadonlySet<string> = new Set()): string {
  const out = [
    `const pad: string = ''`,
    `function send(q: string): string { return 'q=' + q }`,
    `function opt(q?: string): string { return q ?? 'none' }`,
  ]
  for (const u of UNIONS) {
    const U = u.key === 'plain' ? 'Plain' : 'Renamed'
    out.push(header(u, U))
    out.push(`export function c_${u.key}_defaultParam(): string { return dflt${U}() }`)
    for (const [h, hold] of Object.entries(HOLDERS)) {
      for (const [p, pos] of Object.entries(POSITIONS)) {
        const name = `c_${u.key}_${h}_${p}`
        if (skip.has(name)) continue
        const { pre, M, param } = hold(u, U)
        const body = pos(M, u, U)
          .replace(/\bSECOND\b/g, `SECOND_${U}`)
          .replace(/\bshow\(/g, `show${U}(`)
          .replace(/\becho\(/g, `echo${U}(`)
          .replace(/\bback\(/g, `back${U}(`)
          .replace(/\bBox\b/g, `Box${U}`)
        const preText = pre.replace(/\bBox\b/g, `Box${U}`)
        if (param === true) {
          out.push(`function ${name}_inner(m: ${U}): string {\n  ${body}\n}`)
          out.push(`export function ${name}(): string { return ${name}_inner(${lit(u.b)}) }`)
        } else {
          out.push(`export function ${name}(): string {\n  ${preText}\n  ${body}\n}`)
        }
      }
    }
  }

  return `${out.join('\n')}\n`
}

/**
 * The component holders — a signal, a prop, a struct field — compile-checked (no simulator / emulator runs here):
 * the expression-shaped positions as text children, the value written into a String signal, the enum signal `.set`
 * from a String binding, and a String binding passed as the enum prop. The generic-collection and `||` positions are
 * left out: for a value that is the enum on main too they are the matrix's pre-existing gaps (`PRE_EXISTING`).
 */
export function componentCorpus(u: MatrixUnion): string {
  const U = 'Mode'
  const uses = (M: string): string[] => [
    `{'<' + ${M} + '>'}`,
    `{\`[\${${M}}]\`}`,
    `{send(${M})}`,
    `{opt(${M})}`,
    `{${M} === SECOND ? 'eq' : 'ne'}`,
    `{${M} === ${lit(u.a)} ? 'first' : 'other'}`,
    `{JSON.stringify(${M})}`,
    `{show(${M})}`,
    `{'r=' + echo(${M})}`,
    `{${M}.startsWith('li') ? 'y' : 'n'}`,
    `{${M}.split('-').join('+')}`,
    `{String(${M}.length)}`,
    `{String(r[${M}] ?? -1)}`,
    `{${M}}`,
  ]
  const text = (M: string): string => uses(M).map((x) => `      <Text>${x}</Text>`).join('\n')

  return `import { Button, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
type ${U} = ${lit(u.a)} | ${lit(u.b)}
type Box = { m: ${U} }
const SECOND = ${lit(u.b)}
const pad: string = ''
const r: Record<string, number> = { ${lit(u.a)}: 1, ${lit(u.b)}: 2 }
function send(q: string): string { return 'q=' + q }
function opt(q?: string): string { return q ?? 'none' }
function show(x: ${U}): string { return 'v=' + x }
function echo(x: ${U}): ${U} { return x }
function Child(props: { m: ${U}; o?: ${U} }) {
  return (
    <Stack>
${text('props.m')}
    </Stack>
  )
}
export function Screen() {
  const s = signal<${U}>(${lit(u.a)})
  const label = signal<string>('')
  const fromString: ${U} = SECOND
  const reassigned: ${U} = pad === '' ? ${lit(u.b)} : ${lit(u.a)}
  const box: Box = { m: fromString }
  return (
    <Stack>
${text('s()')}
${text('box.m')}
      <Child m={fromString} o={reassigned} />
      <Child m={s()} />
      <Child m={${lit(u.b)}} />
      <Button onPress={() => s.set(fromString)}>set const</Button>
      <Button onPress={() => s.set(reassigned)}>set let</Button>
      <Button onPress={() => s.set(${lit(u.b)})}>set literal</Button>
      <Button onPress={() => label.set(s())}>to string</Button>
    </Stack>
  )
}
`
}
