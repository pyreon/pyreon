/**
 * A const made from the props is put in where its name is used, and a signal is
 * called there. Which occurrence of a name IS that variable is a question of the
 * language: a property, a key, a label, the name of a class and everything that an
 * inner scope binds are not.
 *
 * The TypeScript checker answers it for each form below (`_scope-oracle.ts`), and
 * both backends have to put the value in at exactly those places.
 */
import { createRequire } from 'node:module'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'
import { resolveReadsMany } from './_scope-oracle'

type NativeTransform = (code: string, filename: string, ssr: boolean, known: string[] | null) => { code: string }
let nativeTransform: NativeTransform | null = null

try {
  nativeTransform = createRequire(import.meta.url)('../../native/pyreon-compiler.node').transformJsx
} catch {
  // The JavaScript backend is checked without the optional addon.
}

/** Each is the body of an arrow function. `step` is the const or the signal. */
const FORMS = [
  // a class
  'new (class { run() { use(step) } })().run()',
  'new (class { v = step })()',
  'new (class { static { use(step) } })()',
  'new (class { static { if (a) { var step = 1 } use(step) } })()',
  'new (class { [step]() {} })()',
  'new (class { static [step] = step; #own = step; get v() { return this.#own } })()',
  'new (class { step() { return 1 } })().step()',
  'new (class { step = 1 })()',
  'new (class { accessor step = step })()',
  'new (class step { run() { return step } })()',
  'class extends step {}',
  '{ class K { run() { use(step) } } new K().run() }',
  '{ class step {} use(step) }',
  'new (class { run(step: string): void; run(a: any) { use(step, a) } })().run(1)',
  '{ abstract class K { abstract run(step: string): void; abstract step: string } use(step) }',
  // a function
  '{ function go() { use(step) } go() }',
  '{ function step() {} step() }',
  '{ const go = function step() { return step }; go() }',
  '((a = step) => a)()',
  '((step = 1) => step)()',
  '{ function go(step: string): void; function go(a: any) { use(step, a) } go(1) }',
  '{ function step(a: string): void; function step(a: any) { use(a) } step(1) }',
  '((step) => { { use(step) } })(step)',
  '(({ a = step }) => a)({})',
  '(({ [step]: a }) => a)({})',
  '((...step) => step)()',
  '((...[a = step]) => a)()',
  '((a = step) => { var step = a; use(step) })()',
  '(async () => { await step })()',
  '(function* () { yield step })()',
  // a loop
  '{ for (const step of steps) use(step) }',
  '{ for (const step in steps) use(step) }',
  '{ for (const s of step) use(s) }',
  '{ for (const { a = step } of steps) use(a) }',
  '{ for (let step = 0; step < 2; step++) use(step) }',
  '{ for (let i = step; i < step; i += step) use(step) }',
  '{ for (list[step] of steps) use(1) }',
  '{ while (step) use(step) }',
  '{ do use(step); while (step) }',
  '{ step: for (;;) { break step } }',
  '{ outer: while (1) { step: do { continue outer } while (step) } }',
  // another statement
  '{ throw step }',
  '{ if (step) use(step); else use(step) }',
  '{ try { use(step) } catch { use(step) } finally { use(step) } }',
  '{ try { a() } catch (step) { use(step) } }',
  '{ try { a() } catch ({ a = step }) { use(a) } }',
  '{ try { a() } catch { const step = 1; use(step) } use(step) }',
  '{ switch (step) { case step: use(step) } }',
  '{ switch (1) { case 1: const step = 2; use(step) } }',
  '{ switch (step) { case 1: const step = 2; use(step) } }',
  '{ switch (step) { case 1: { const step = 2; use(step) } } }',
  // a declaration
  '{ const step = 1; use(step) }',
  '{ const { step } = o; use(step) }',
  '{ const { a = step } = o; use(a) }',
  '{ const { [step]: a } = o; use(a) }',
  '{ const { step: a } = o; use(a) }',
  '{ use(step); { const step = 1; use(step) } use(step) }',
  '{ if (a) { var step = 2 } use(step) }',
  '{ for (var step of steps) {} use(step) }',
  '{ interface R { step: string } use(step) }',
  '{ interface R { go(step: string): void } use(step) }',
  '{ type R = { step: string }; use(step) }',
  '{ enum E { step = 1 } use(step) }',
  '{ enum E { a = step } use(step) }',
  '{ enum E { step = 1, b = step } use(step) }',
  '{ enum step { a = 1 } use(step.a) }',
  '{ const enum step { a = 1 } use(step.a) }',
  '{ if (a) { enum step { a = 1 } use(step) } use(step) }',
  '{ switch (a) { case 1: enum step { a = 1 } use(step) } }',
  // the place that an assignment writes
  '{ list[step] = 1 }',
  '{ list[step].n = 1 }',
  '{ list[step]++ }',
  '{ ;[list[step]] = [1] }',
  '{ ;({ a: list[step] } = o) }',
  '{ let q; ({ q = step } = o) }',
  // an expression
  'import(step)',
  '`${step}`',
  'tag`${step}`',
  'o.step',
  'o?.step',
  'o?.[step]?.(step)',
  'o[step].step',
  '({ step: step })',
  '({ [step]: 1 })',
  '({ step() { return step } })',
  '({ get step() { return step } })',
  '({ async *step() { yield* step } })',
  '({ ...step })',
  '[...step]',
  'use(...step)',
  'typeof step',
  'delete o[step]',
  '(1, step)',
  'step ? step : step ?? step',
  '(step as string)',
  '(step satisfies string)',
  'step!',
  '((x: step) => x)(1)',
]

/** The name is only written: it keeps what the source says. */
const WRITES = ['{ step = 1 }', '{ step++ }', '{ (step as any) = 1 }', '{ ;[step] = [1] }', '{ ;({ step } = o) }', '{ ;({ step = 1 } = o) }', '{ for (step of steps) {} }']

/** The JSX in it is compiled too, so only the backends are compared. */
const WITH_JSX = [
  'open(<b title={step}>{step}</b>)',
  'open(<Box {...step}>{step}</Box>)',
  'open(<step.Item />)',
  'open(<><i>{step}</i></>)',
  'open(<Box step={step} render={(step) => <b>{step}</b>} />)',
  'open(<Box render={({ step }) => <b>{step}</b>} foot={<i>{step}</i>} />)',
  'open(<Box render={function step() { return <b>{step}</b> }} />)',
  'open(<Box render={() => { if (a) { var step = 1 } return <b>{step}</b> }} />)',
  '({ step })',
  '#own in step',
]

const DECLARED = { const: 'props.step', signal: 'signal(1)' }

const inHandler = (kind: keyof typeof DECLARED, form: string): string =>
  `export function App(props) { const step = ${DECLARED[kind]}; return <button onClick={() => ${form}}>t</button> }`

const inText = (kind: keyof typeof DECLARED, form: string): string =>
  `export function App(props) { const step = ${DECLARED[kind]}; return <p>{run(() => ${form})}</p> }`

/** `form` with `(props.step)` at each place where the checker says that `step` is the const. */
function expected(form: string, reads: boolean[]): string {
  let i = 0

  return form.replace(/\bstep\b/g, (name) => (reads[i++] ? '(props.step)' : name))
}

const emits = (source: string): [string, string][] => {
  const out: [string, string][] = [['JavaScript', transformJSX_JS(source, 'names.tsx').code]]
  if (nativeTransform) out.push(['Rust', nativeTransform(source, 'names.tsx', false, null).code])

  return out
}

describe('the names an expression uses', () => {
  const sources = FORMS.map((form) => inHandler('const', form))
  const oracle = resolveReadsMany(sources.map((code) => ({ code })), 'step')

  it.each(FORMS.map((form, i) => [form, i] as const))('%s', (form, i) => {
    const { reads, invalid } = oracle[i]!
    expect(invalid).toBeNull()
    // The first is the const itself, the second the property in `props.step`.
    const want = expected(form, reads.slice(2))
    for (const source of [sources[i]!, inText('const', form)]) {
      for (const [backend, code] of emits(source)) expect(code, backend).toContain(`() => ${want}`)
    }
  })

  it.each(WRITES)('%s keeps the name', (form) => {
    for (const kind of ['const', 'signal'] as const) {
      for (const [backend, code] of emits(inHandler(kind, form))) expect(code, backend).toContain(`() => ${form}`)
    }
  })

  it.each(['import.meta.url, meta', 'new.target, meta'])('%s', (args) => {
    const source = `export function App(props) { const meta = props.meta, target = props.target; return <button onClick={function () { log(${args}) }}>t</button> }`
    for (const [backend, code] of emits(source)) expect(code, backend).toContain(`log(${args.replace(', meta', ', (props.meta)')})`)
  })

  it('both backends write the same valid code for a const and for a signal', () => {
    const wrong: string[] = []
    for (const form of [...FORMS, ...WRITES, ...WITH_JSX]) {
      for (const source of [inHandler('const', form), inText('const', form), inHandler('signal', form), inText('signal', form)]) {
        const [js, rust] = emits(source)
        if (parseSync('out.tsx', js![1]).errors.length > 0) wrong.push(`no valid code: ${form}`)
        if (rust && rust[1] !== js![1]) wrong.push(`the backends differ: ${form}`)
      }
    }
    expect(wrong).toEqual([])
  })
})

describe('what is live', () => {
  const inClass = (jsx: string): string => `let last = 0; last++; class K { #own; static App(props) { return ${jsx} } }`

  it.each(['import(props.path)', "import('./x', props.options)", 'props.box.#own', '#own in props.box', 'props.make<string>'])(
    '%s as the prop of a component',
    (value) => {
      for (const [backend, code] of emits(inClass(`<Row value={${value}} />`))) expect(code, backend).toContain(`value={_rp(() => ${value})}`)
    },
  )

  it('a handler from the props, also when its type names a variable that changes', () => {
    for (const [backend, code] of emits(inClass('<button onClick={props.on as typeof last}>t</button>')))
      {expect(code, backend).toContain('(__ev) => ((props.on as typeof last) || undefined)?.(__ev)')}
  })
})

describe('a function in a const', () => {
  it('that reads the props stays one function', () => {
    const source =
      'export function App(props) { const save = (item) => props.onSave(props.list, item); return <ul onClick={save}>{props.items.map((item) => <li><Row onPick={save} onClick={() => save(item)} /></li>)}</ul> }'
    for (const [backend, code] of emits(source)) expect(code.split('props.onSave'), backend).toHaveLength(2)
  })

  it('that uses a const made from the props is put in with the value', () => {
    const source =
      'export function App(props) { const list = props.list; const save = () => store(list); return <button onClick={save}>t</button> }'
    for (const [backend, code] of emits(source)) expect(code, backend).toContain('__ev_click = (() => store((props.list)))')
  })
})

describe('the names a const made from the props mentions', () => {
  it('a key or a property of that name does not keep the const from being put in', () => {
    const source =
      'export function App(props) { const box = { tag: props.tag, id: props.o.tag }; return <ul>{props.tags.map((tag) => <li style={box}>{tag}</li>)}</ul> }'
    for (const [backend, code] of emits(source)) expect(code, backend).toContain('({ tag: props.tag, id: props.o.tag })')
  })

  it('a parameter of its own does not either', () => {
    const source =
      'export function App(props) { const on = props.tags.filter((tag) => tag.on); return <ul>{props.tags.map((tag) => <li title={on.length}>{tag.id}</li>)}</ul> }'
    for (const [backend, code] of emits(source)) expect(code, backend).toContain('(props.tags.filter((tag) => tag.on)).length')
  })

  it('a parameter in the signature of an overload does not either', () => {
    const source =
      'export function App(props) { const tag = props.tag; return <p>{new (class { go(props: string): void; go(a: any) { return a } })().go(tag)}</p> }'
    for (const [backend, code] of emits(source)) expect(code, backend).toContain('.go((props.tag))')
  })

  it('an element in the default of a signature follows like one beside it', () => {
    const source =
      'export function App(props) { const tag = props.tag; return <p>{new (class { go(a = <b title={tag} />): void; go(a: any) { return a } })().go(tag)}</p> }'
    for (const [backend, code] of emits(source)) {
      expect(code, backend).toContain('title={() => (props.tag)}')
      expect(code, backend).toContain('.go((props.tag))')
    }
  })

  it('a variable that the place of use binds anew does', () => {
    const source =
      "const tag = 'x'\nexport function App(props) { const label = props.label + tag; return <ul>{props.tags.map((tag) => <li title={label}>{tag}</li>)}</ul> }"
    for (const [backend, code] of emits(source)) expect(code, backend).toContain('"title", label)')
    const inOneText =
      "const tag = 'x'\nexport function App(props) { const label = props.label + tag; return <p>{props.tags.map((tag) => label + tag).join()}</p> }"
    for (const [backend, code] of emits(inOneText)) expect(code, backend).toContain('(tag) => label + tag')
  })
})
