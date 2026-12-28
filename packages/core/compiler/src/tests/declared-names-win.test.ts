/**
 * A const made from the props is put in where its name is used. A name that the
 * expression declares itself is another variable: `for (const step of steps)
 * save(step)` saves the item of the loop, also when the component has a
 * `const step = props.step`.
 *
 * Every kind of declaration is compiled here with every way to write its
 * pattern, by both backends. The TypeScript checker (`_scope-oracle.ts`)
 * confirms that no form reads the const.
 */
import { createRequire } from 'node:module'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'
import { resolveReadsMany } from './_scope-oracle'

type Backend = (code: string, filename: string, ssr: boolean) => string
const backends: [string, Backend][] = [['js', (code, file, ssr) => transformJSX_JS(code, file, { ssr }).code]]

try {
  const native = createRequire(import.meta.url)('../../native/pyreon-compiler.node') as {
    transformJsx: (code: string, file: string, ssr: boolean, known: null) => { code: string }
  }
  backends.push(['rust', (code, file, ssr) => native.transformJsx(code, file, ssr, null).code])
} catch {
  // The JavaScript backend is checked without the optional addon.
}

const PATTERNS = [
  'step',
  '{ step }',
  '{ a: step }',
  '{ step = 1 }',
  '{ a: { step } }',
  '{ ...step }',
  '[step]',
  '[step = 1]',
  '[a, ...step]',
]

/** Each is the body of an arrow function; USE reads the declared name. */
const DECLARATIONS: Record<string, (pattern: string) => string> = {
  'for-of const': (p) => `{ for (const ${p} of steps) USE }`,
  'for-of let': (p) => `{ for (let ${p} of steps) { USE } }`,
  'for-of var': (p) => `{ for (var ${p} of steps) USE }`,
  'for-of var, read after it': (p) => `{ for (var ${p} of steps) {} USE }`,
  'for-of with a function': (p) => `{ for (const ${p} of steps) later(() => USE) }`,
  'for-in': (p) => `{ for (const ${p} in steps) USE }`,
  'for-in var, read after it': (p) => `{ for (var ${p} in steps) {} USE }`,
  'for head': (p) => `{ for (let ${p} = o; more(); next()) USE }`,
  catch: (p) => `{ try { run() } catch (${p}) { USE } }`,
  const: (p) => `{ const ${p} = o; USE }`,
  'const of a block': (p) => `{ if (a) { const ${p} = o; USE } }`,
  'var of a block, read after it': (p) => `{ if (a) { var ${p} = o } USE }`,
  'const of a case': (p) => `{ switch (a) { case 1: const ${p} = o; USE } }`,
  'let of another case': (p) => `{ switch (a) { case 1: let ${p} = o; break; default: USE } }`,
  'var of a case, read after it': (p) => `{ switch (a) { case 1: var ${p} = o } USE }`,
  'arrow function': (p) => `steps.map((${p}) => USE)`,
  'function expression': (p) => `steps.map(function (${p}) { return USE })`,
  'function declaration': (p) => `{ function go(${p}) { return USE } go(o) }`,
  'method of an object': (p) => `({ go(${p}) { return USE } })`,
  'method of a class': (p) => `new (class { go(${p}) { return USE } })()`,
  'var in a function': (p) => `(() => { if (a) { var ${p} = o } return USE })()`,
  'var in a static block': (p) => `new (class { static { if (a) { var ${p} = o } USE } })()`,
}

const OTHERS = [
  '((...step) => USE)(1)',
  '((...[step]) => USE)(1)',
  '((...{ length: step }) => USE)(1)',
  '(function (...step) { return USE })(1)',
  '({ go(...step) { return USE } })',
  '{ function step() {} USE }',
  '{ class step {} USE }',
  '{ enum step { a = 1 } USE }',
  '{ const enum step { a = 1 } USE }',
  '{ enum Kind { step = 1, next = step } run(Kind.next) }',
  '{ enum Kind { "step" = 1, next = step } run(Kind.next) }',
  '{ enum Kind { [`step`] = 1, next = step } run(Kind.next) }',
  '{ switch (a) { case 1: function step() {} USE } }',
  '{ switch (a) { case 1: class step {} USE } }',
  '{ switch (a) { case 1: enum step { a = 1 } USE } }',
  '(function step() { return USE })()',
  '(async function step() { return USE })()',
  'new (class step { go() { return USE } })()',
  // the name of a member or a label is no variable at all
  '{ step: for (;;) { break step } }',
  'new (class { step = 1; go() { return this.step } })()',
  'new (class { accessor step = 1 })()',
  'new (class { step() {} })()',
  '{ enum Kind { step = 1 } run(Kind.step) }',
  '{ interface Kind { step: string } run() }',
]

const READS = { value: 'use(step)', element: 'use(<b title={step}>{step}</b>)' }

const FORMS = [
  ...Object.entries(DECLARATIONS).flatMap(([kind, make]) => PATTERNS.map((p) => [`${kind} ${p}`, make(p)] as const)),
  ...OTHERS.map((form) => [form, form] as const),
]

const CASES = FORMS.flatMap(([name, form]) =>
  form.includes('USE')
    ? Object.entries(READS).map(([read, use]) => [`${name}, ${read}`, form.replace('USE', use)] as const)
    : [[name, form] as const],
)

/** The const is read beside the form, so the compiler has to look for its name in the whole expression. */
const handler = (form: string) =>
  `export function App(props) { const step = props.step; return <button onClick={() => [see(step), () => ${form}]}>go</button> }`

const child = (form: string) =>
  `export function App(props) { const step = props.step; return <p>{run(see(step), () => ${form})}</p> }`

const count = (code: string): number => code.split('props.step').length - 1

describe('a name that the expression declares is not the const from the props', () => {
  it('the native backend is present wherever the job says it builds one', () => {
    if (process.env.PYREON_REQUIRE_NATIVE_COMPILER) expect(backends.map(([name]) => name)).toContain('rust')
  })

  it('no form reads the const', () => {
    const results = resolveReadsMany(CASES.map(([, form]) => ({ code: handler(form) })), 'step')
    // Declared, and read once: by `see(step)`.
    const wrong = CASES.filter((_, i) => results[i]!.invalid !== null || results[i]!.reads.filter(Boolean).length !== 1)
    expect(wrong).toEqual([])
  })

  describe.each(backends)('%s', (_, compile) => {
    it.each(CASES)('%s', (_name, form) => {
      for (const source of [handler(form), child(form)]) {
        for (const ssr of [false, true]) {
          const code = compile(source, 'a.tsx', ssr)
          expect(count(code), code).toBe(2)
          expect(parseSync('a.tsx', code).errors, code).toEqual([])
        }
      }
    })

    it('the value of a switch is read outside of its cases', () => {
      const code = compile(handler('{ switch (step) { case 1: const step = 2; use(step) } }'), 'a.tsx', false)
      expect(count(code), code).toBe(3)
      expect(code).toContain('switch ((props.step)) { case 1: const step = 2; use(step) }')
    })
  })
})
