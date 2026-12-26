/**
 * Where a name is declared makes no difference to the code around it: a
 * function above `let count = state(0)` reads and writes the state, and one
 * above an inner `const count` reads that, never an outer state.
 *
 * Checked by RUNNING the output of both compilers with the real reactivity,
 * next to the same source as plain JavaScript, where a marker returns its value.
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { computed, createStore, effect, signal } from '@pyreon/reactivity'
import ts from 'typescript'
import { diagnoseError } from '../diagnose'
import { transformPlain } from '../plain'
import { generate } from './_plain-fuzz'

interface Output {
  code: string
  warnings: string[]
}

type NativePlain = (code: string, filename: string, known: string[] | null) => { code: string; warnings: Array<{ message: string }> } | null

let nativePlain: NativePlain | null = null

try {
  nativePlain =
    (createRequire(import.meta.url)(join(__dirname, '..', '..', 'native', 'pyreon-compiler.node')) as { transformPlain?: NativePlain })
      .transformPlain ?? null
} catch {
  // JS-only run: the JS pre-pass is still executed.
}

const HEADER = `'use plain'\nimport { state, derived, effect } from '@pyreon/core/plain'\n`

/** The output of the pre-pass, the same from both compilers. */
function compile(source: string): Output {
  const js = transformPlain(source, 'c.tsx')
  if (!js) throw new Error('[test] not a Plain Mode module')
  const output = { code: js.code, warnings: js.warnings.map((w) => w.message) }
  if (nativePlain) {
    const rust = nativePlain(source, 'c.tsx', null)
    expect({ code: rust?.code, warnings: rust?.warnings.map((w) => w.message) }).toEqual(output)
  }

  return output
}

type Element = (props: object) => unknown

const h = (tag: string | Element, props: object | null, ...children: unknown[]): unknown =>
  typeof tag === 'function' ? tag(props ?? {}) : [tag, props, children]

/** What a program finds around it: the runtime of the output, or markers that return their value. */
const COMPILED = { signal, computed, createStore, effect, __plainTag: ({ _tag, ...props }: { _tag: string | Element }) => h(_tag, props) }

const same = <T>(value: T): T => value
const valueOf = (read: () => unknown): unknown => read()

const JAVASCRIPT = {
  state: Object.assign(same.bind(null), { raw: same, from: valueOf }),
  derived: Object.assign(same.bind(null), { from: valueOf }),
}

/** Runs a program and returns what it logged. */
function run(code: string, runtime: object): string[] {
  const logs: string[] = []
  const names = {
    ...runtime,
    h,
    log: (value: unknown) => void logs.push(JSON.stringify(value)),
    one: 1,
    given: (value: unknown) => signal(value),
    Home: () => 'home',
    About: () => 'about',
  }
  const js = ts
    .transpile(code, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React, jsxFactory: 'h' })
    .replace(/^import .*$/gm, '')
    .replace(/^export (?:\{\};)?/gm, '')
  new Function(...Object.keys(names), `'use strict';\n${js}`)(...Object.values(names))

  return logs
}

/** Logs of the output and of plain JavaScript; the output compiles without a warning. */
function both(program: string): { output: string[]; javascript: string[] } {
  const { code, warnings } = compile(HEADER + program)
  expect(warnings).toEqual([])

  return { output: run(code, COMPILED), javascript: run(program, JAVASCRIPT) }
}

/** `x`: its declaration, how its value is read, and what may be written to it. */
interface Kind {
  declare: string
  read: 'x' | 'x.n'
  writes: string[]
}

const WRITES = ['x = 5', 'x += 2', 'x++', 'log(--x)', '[x] = [5]']

const KINDS: Record<string, Kind> = {
  'state()': { declare: 'let x = state(1)', read: 'x', writes: WRITES },
  'state(), the second of its line': { declare: 'let y = state(0), x = state(1)', read: 'x', writes: WRITES },
  'state.raw()': { declare: 'let x = state.raw(1)', read: 'x', writes: WRITES },
  'state.from()': { declare: 'let x = state.from(given(1))', read: 'x', writes: WRITES },
  'deep state': { declare: 'let x = state({ n: 1 })', read: 'x.n', writes: ['x.n = 5', 'x.n++', 'x = { n: 5 }'] },
  'derived()': { declare: 'const x = derived(one + 0)', read: 'x', writes: [] },
  'derived.from()': { declare: 'const x = derived.from(given(1))', read: 'x', writes: [] },
  // no state: the name of the body itself, never the one outside
  let: { declare: 'let x = 1', read: 'x', writes: WRITES },
  const: { declare: 'const x = 1', read: 'x', writes: [] },
  'a pattern': { declare: 'const { a: [x] } = { a: [1] }', read: 'x', writes: [] },
  class: { declare: 'class x { static n = 1 }', read: 'x.n', writes: [] },
  enum: { declare: 'enum x { n = 1 }', read: 'x.n', writes: [] },
}

const READS = ['log(@)', 'log(<p title={@}>{@}</p>)', 'log((() => @ + 1)())']

/** `@USE@` is a function that uses `x`, `@DECLARE@` declares it further down, `@END@` calls the function. */
const PLACES: Record<string, string> = {
  'a module': '@USE@\nexport @DECLARE@\n@END@',
  'a component': 'function C() {\n@USE@\n@DECLARE@\n@END@\n}\nC()',
  'a component, below a state outside it': `let x = state('outside')\nfunction C() {\n@USE@\n@DECLARE@\n@END@\n}\nC()`,
  'an arrow, below a state outside it': `let x = state('outside')\nconst C = () => {\n@USE@\n@DECLARE@\n@END@\n}\nC()`,
  'a block, below a state outside it': `let x = state('outside'); {\n@USE@\n@DECLARE@\n@END@\n}`,
  'a switch, below a state outside it': `let x = state('outside'); switch (one) { case 0:\n@USE@\nbreak; case 1:\n@DECLARE@\n@END@\n}`,
  'a try, below a state outside it': `let x = state('outside'); try {\n@USE@\n@DECLARE@\n@END@\n} finally { log(x) }`,
  'a static block, below a state outside it': `let x = state('outside'); class K { static {\n@USE@\n@DECLARE@\n@END@\n} }`,
}

describe('Plain Mode — a function above a declaration uses what is declared', () => {
  for (const [place, program] of Object.entries(PLACES)) {
    it.each(Object.entries(KINDS))(`${place}: %s`, (_name, { declare, read, writes }) => {
      const uses = [...READS.map((use) => use.replaceAll('@', read)), ...(read === 'x' ? ['log({ x })'] : []), ...writes]
      for (const use of uses) {
        const { output, javascript } = both(
          program
            .replace('@USE@', `function use() { ${use} }`)
            .replace('@DECLARE@', declare)
            .replace('@END@', `use(); log(${read})`),
        )
        expect(output, use).toEqual(javascript)
        expect(output, use).not.toHaveLength(0)
      }
    })
  }

  it('`count++` above the declaration is a write to the state', () => {
    const { code, warnings } = compile(`${HEADER}export function C() {
  const add = () => { count++ }
  let count = state(0)
  return <button onClick={add}>{count}</button>
}`)
    expect(code).toContain('const add = () => { count.set(count() + 1) }')
    expect(warnings).toEqual([])
  })

  it('an element whose tag is a state', () => {
    const { output, javascript } = both('const show = () => log(<View />)\nlet View = state(Home)\nshow()\nView = About\nshow()')
    expect(output).toEqual(['"home"', '"about"'])
    expect(javascript).toEqual(output)
  })

  it('a derived above the state it is made from', () => {
    // It is made on its first read, so the state may stand below it; without the marker this throws.
    const { code, warnings } = compile(`${HEADER}const show = () => log(next)\nconst next = derived(count + 1)\nlet count = state(1)\nshow()\ncount++\nshow()`)
    expect(warnings).toEqual([])
    expect(run(code, COMPILED)).toEqual(['2', '3'])
  })

  it('`signalOf` above the declaration hands over the signal', () => {
    const { code, warnings } = compile(`'use plain'\nimport { state, signalOf } from '@pyreon/core/plain'\nconst give = () => signalOf(count)\nlet count = state(1)\ngive().set(5)\nlog(count)`)
    expect(warnings).toEqual([])
    expect(run(code, COMPILED)).toEqual(['5'])
  })

  it('a function of the body that is named like a marker is that function', () => {
    const { output } = both('function f() { const make = () => state(1); const state = (n) => n + 1; return make() }\nlog(f())')
    expect(output).toEqual(['2'])
  })

  it('a program compiles to the same lines when its state is declared last', () => {
    const declaration = /^(?:let|const) \w+ = (?:state|derived|plainState|plainDerived)\b/
    const lines = (parts: string[][]): string[] => compile(parts.flat().join('\n')).code.split('\n').sort()
    let moved = 0
    for (let seed = 1; seed <= 200; seed++) {
      // An effect runs where it stands, so it differs (below).
      const [directive, imports, ...body] = generate(seed).split('\n').filter((line) => !line.startsWith('effect('))
      const states = body.filter((line) => declaration.test(line))
      const rest = body.filter((line) => !declaration.test(line))
      if (states.length > 0 && rest.length > 0) moved++
      expect(lines([[directive!, imports!], rest, states]), `seed ${seed}`).toEqual(lines([[directive!, imports!], states, rest]))
    }
    expect(moved).toBeGreaterThan(190)
  })
})

describe('Plain Mode — an effect above a declaration', () => {
  it('does not read the state ahead of its condition: the first run is too early for it', () => {
    const { code, warnings } = compile(`${HEADER}export function C({ on }) {
  effect(() => { if (on) log(count) })
  let count = state(0)
  effect(() => { if (on) log(count) })
}`)
    expect(code).toContain('effect(() => { if (props.on) log(count()) })\n  const count = signal(0)\n')
    expect(code).toContain('effect(() => { try { count() } catch {} if (props.on) log(count()) })\n}')
    expect(warnings).toEqual([])
  })

  it('follows it when the function around the effect is called later', () => {
    const { code } = compile(`${HEADER}const start = () => effect(() => { log('run'); if (on) log(count) })
let on = state(false), count = state(0)
start()
count = 1
on = true`)
    expect(run(code, COMPILED)).toEqual(['"run"', '"run"', '"run"', '1'])
  })
})

describe('Plain Mode — what a use above the declaration keeps', () => {
  it('props that a pattern in the body takes below a function that reads them: read once, with a warning', () => {
    const program = `function C(props) { const show = () => name + rest.b; const { name, ...rest } = props; return show() }\nlog(C({ name: 'a', b: 'b' }))`
    const { code, warnings } = compile(HEADER + program)
    expect(code).toContain('const { name, ...rest } = props;')
    expect(warnings).toEqual([
      '[plain] `name` is used above its declaration: props destructuring kept, read once, not live. Move the destructuring up.',
    ])
    expect(run(code, COMPILED)).toEqual(['"ab"'])
  })

  it('the same pattern above the function is live', () => {
    const { code, warnings } = compile(`${HEADER}function C(props) { const { name } = props; const show = () => name; return show() }`)
    expect(code).toContain('const show = () => props.name')
    expect(warnings).toEqual([])
  })

  const early = (above: string, tail: string): Output =>
    compile(`${HEADER}export function C() {
  let wait = state(true)
  ${above}
  if (wait) return <i>wait</i>
  ${tail}
  return <button onClick={add}>{count}</button>
}`)
  const message =
    '[plain] a reactive early return could not be made live: the statement tail declares a hoisted `function`/`var`, or a name that is used above the conditional. Move those above it, or the branch is evaluated ONCE.'

  it.each(['let count = state(0)', 'const count = 0', 'class count {}'])('an early return above `%s`, which a function above the condition uses', (tail) => {
    const { code, warnings } = early('const add = () => log(count)', tail)
    expect(code).not.toContain('return () => {')
    expect(warnings).toEqual([message])
    expect(diagnoseError(message)?.fix).toContain('above the condition')
  })

  it('an early return above a name that only the rest of the body uses is live', () => {
    const { code, warnings } = early('', 'let count = state(0); const add = () => { count++ }')
    expect(code).toMatch(/return \(\) => \{\n\s*if \(wait\(\)\)/)
    expect(warnings).toEqual([])
  })
})
