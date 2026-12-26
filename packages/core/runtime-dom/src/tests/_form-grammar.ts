/**
 * The ways to write a value in JSX, for `every-form-follows.test.ts`: where the value
 * comes from, the expression around it, the place it stands in, and how the component
 * around it is written. `x()` is the value (a text), `c()` a condition; the component
 * gets both as props too.
 */

export interface Source {
  /** The expression that reads the value. */
  read: string
  /** What the component does before its JSX. */
  setup?: string
  /** The component's parameter, `props` when left out. */
  params?: string
  /** Statements in a block around the JSX, for a `const` that lives there. */
  block?: string
}

const from = (read: string, setup?: string, more?: Partial<Source>): Source => ({ read, ...(setup ? { setup } : {}), ...more })

const own = "const [own] = splitProps(props, ['x'])"
const merged = "const all = mergeProps({ x: 'd' }, props)"
const local = 'const n = signal(x.peek()); follow(n)'

/** Every one of these is live: JSX that reads it shows the value of now. */
export const SOURCES: Source[] = [
  // Signals.
  from('x()'),
  from('known'),
  from('known()'),
  from('n', local),
  from('n()', local),
  from('d', 'const d = computed(() => x())'),
  from('d()', 'const d = computed(() => x())'),
  from('list[0]()', 'const list = [x]'),
  // Props, however the key and the object are written.
  from('props.x'),
  from("props['x']"),
  from("props['data-x']"),
  from('props[`x`]'),
  from('props[KEY]'),
  from('props[key]', "const key = 'x'"),
  from('props?.x'),
  from("props?.['x']"),
  from('props!.x'),
  from('(props as any).x'),
  from("(props as any)['x']"),
  from('(props).x'),
  from('props.a.b'),
  from("props.a['b']"),
  from("props['a'].b"),
  from('props.a?.b'),
  from('props.f()'),
  from("props['f']()"),
  from('props.x', '', { params: 'props: { x: string; c: boolean }' }),
  from('props.x', '', { params: 'props = {}' }),
  from('p.x', '', { params: 'p' }),
  from('p.x', 'const p = props'),
  from('p.x', 'const p = props as any'),
  // A `const` made from props.
  from('v', 'const v = props.x'),
  from('v', "const v = props['x']"),
  from('v', 'const v = props[KEY]'),
  from('v', 'const v = props?.x'),
  from('v', 'const v = (props as any).x'),
  from('v', 'const v: string = props.x'),
  from('v', 'const v = props.x as string'),
  from('v', "const v = props.x ?? 'd'"),
  from('v', 'const v = same(props.x)'),
  from('v', 'const v = props.f()'),
  from('v', 'const first = props.x; const v = first'),
  from('v', 'const first = props.x; const v = `${first}`'),
  from('v.b', 'const v = props.a'),
  from("v['b']", 'const v = props.a'),
  from('o.v', 'const o = { v: props.x }'),
  from('o[0]', 'const o = [props.x]'),
  from('v', '', { block: 'const v = props.x' }),
  from('v', 'const v = props.x', { block: '' }),
  // `splitProps` and `mergeProps`.
  from('own.x', own),
  from("own['x']", own),
  from('rest.x', "const [, rest] = splitProps(props, ['c'])"),
  from('v', `${own}; const v = own.x`),
  from('parts[0].x', "const parts = splitProps(props, ['x'])"),
  from('all.x', merged),
  from("all['x']", merged),
  from('v', `${merged}; const v = all.x`),
  // A function, a method or a getter that reads.
  from('get()', 'const get = () => props.x'),
  from('get()', "const get = () => props['x']"),
  from('get()', 'function get() { return props.x }'),
  from('read()'),
  from('o.get()', 'const o = { get: () => x() }'),
  from("o['get']()", 'const o = { get: () => x() }'),
  from('o.get?.()', 'const o = { get: () => x() }'),
  from('o.get()', 'const o = { get() { return props.x } }'),
  from('context()', 'const context = useContext(Live)'),
  from('context.s()', 'const context = useContext(Holder)'),
]

/** What stands around the value, `s` being its text. */
export const EXPRESSIONS: ((s: string) => string)[] = [
  (s) => s,
  (s) => `(${s})`,
  (s) => `(${s} as string)`,
  (s) => `${s}!`,
  (s) => `(${s} satisfies string)`,
  (s) => `${s} === 'blue' ? 'yes' : 'no'`,
  (s) => `c() ? ${s} : 'green'`,
  (s) => `c() && ${s}`,
  (s) => `${s} && c() && 'q'`,
  (s) => `${s} || 'green'`,
  (s) => `(c() ? null : 'q') ?? ${s}`,
  (s) => `\`t-\${${s}}\``,
  (s) => `same(${s})`,
  (s) => `String(${s}).toUpperCase()`,
  (s) => `({ v: ${s} }).v`,
  (s) => `[${s}][0]`,
  (s) => `[...String(${s})].join('-')`,
  (s) => `({ ...{ v: ${s} } }).v`,
  (s) => `JSON.stringify({ [String(${s})]: 1 })`,
  (s) => `LOOK[${s}]`,
  (s) => `typeof ${s} + ${s}`,
  (s) => `!!${s}`,
  (s) => `(0, ${s})`,
  (s) => `(() => ${s})()`,
  (s) => `['k'].map((k) => k + ${s}).join()`,
  (s) => `['red', 'blue'].filter((k) => k === ${s}).length`,
  (s) => `['red', 'blue'].find(function (k) { return k === ${s} })`,
  (s) => `({ f: () => ${s} }).f()`,
  (s) => `new String(${s}).valueOf()`,
]

/** Where the value stands, `e` being the whole expression. */
export const PLACES: ((e: string) => string)[] = [
  // Text.
  (e) => `<p>{${e}}</p>`,
  (e) => `<p>a {${e}} b</p>`,
  (e) => `<p>{${e}} {${e}}</p>`,
  (e) => `<p><b>k</b>{${e}}</p>`,
  (e) => `<>{${e}}</>`,
  (e) => `<div><p><i>{${e}}</i></p></div>`,
  (e) => `<p>{[${e}, 'k']}</p>`,
  // Attributes and properties of an element.
  (e) => `<p title={${e}}>t</p>`,
  (e) => `<p data-v={${e}}>t</p>`,
  (e) => `<button disabled={${e}}>t</button>`,
  (e) => `<p class={${e}}>t</p>`,
  (e) => `<p class={['a', ${e}]}>t</p>`,
  (e) => `<p class={{ on: ${e} }}>t</p>`,
  (e) => `<p class={{ [String(${e})]: true }}>t</p>`,
  (e) => `<p style={'color: ' + (${e})}>t</p>`,
  (e) => `<p style={{ '--v': ${e} }}>t</p>`,
  (e) => `<input value={${e}} />`,
  (e) => `<input type="checkbox" checked={${e}} />`,
  (e) => `<textarea value={${e}} />`,
  (e) => `<svg><g id={${e}}><text>{${e}}</text></g></svg>`,
  (e) => `<x-foo data-v={${e}}>{${e}}</x-foo>`,
  (e) => `<p {...{ title: ${e} }}>t</p>`,
  (e) => `<p {...asTitle(${e})}>t</p>`,
  (e) => `<p dangerouslySetInnerHTML={{ __html: ${e} }} />`,
  // Functions: they read when they run.
  (e) => `<button onClick={() => hit(${e})}>t</button>`,
  (e) => `<button onClick={() => { const q = ${e}; hit(q) }}>t</button>`,
  (e) => `<button onClick={() => { [1].forEach(() => hit(${e})) }}>t</button>`,
  (e) => `<button onClick={hitter(() => ${e})}>t</button>`,
  (e) => `<button ref={(el) => { if (el) el.onclick = () => hit(${e}) }}>t</button>`,
  (e) => `<Press onClick={() => hit(${e})} />`,
  // A handler that is chosen.
  (e) => `<button onClick={(${e}) === 'blue' ? () => hit(1) : () => hit(2)}>t</button>`,
  (e) => `<button onClick={(${e}) === 'blue' && (() => hit(1))}>t</button>`,
  (e) => `<Press onClick={(${e}) === 'blue' ? () => hit(1) : undefined} />`,
  // Components.
  (e) => `<Show1 v={${e}} />`,
  (e) => `<ShowData data-v={${e}} />`,
  (e) => `<ShowIn o={{ v: ${e} }} />`,
  (e) => `<Around>{${e}}</Around>`,
  (e) => `<Around>a {${e}}<b>k</b></Around>`,
  (e) => `<Around><b title={${e}}>{${e}}</b></Around>`,
  (e) => `<Slot el={<b title={${e}}>{${e}}</b>} />`,
  (e) => `<Slot2 render={() => <b title={${e}}>{${e}}</b>} />`,
  (e) => `<div><Show when={${e}} fallback={<i>no</i>}><b>yes</b></Show></div>`,
  // Lists and branches.
  (e) => `<ul><For each={[${e}]} by={(k) => String(k)}>{(r) => <li>{r}</li>}</For></ul>`,
  (e) => `<ul><For each={ROWS} by={(k) => k}>{(r) => <li title={${e}}>{r}{${e}}</li>}</For></ul>`,
  (e) => `<ul>{ROWS.map((r) => <li title={${e}}>{r}{${e}}</li>)}</ul>`,
  (e) => `<div>{c() ? <b title={${e}}>{${e}}</b> : <i>no</i>}</div>`,
  (e) => `<div>{(${e}) === 'blue' ? <b>blue</b> : <i>other</i>}</div>`,
]

/** A function that reads the value, given as it is: `{get}`, `title={get}`. */
export const GETTERS: Source[] = [
  from('get', 'const get = () => props.x'),
  from('get', 'const get = function () { return props.x }'),
  from('get', 'const get = (() => props.x) as () => string'),
  from('get', 'const v = props.x; const get = () => v'),
  from('second', 'const get = () => props.x; const second = () => get()'),
  from('get', 'function get() { return props.x }'),
]

export const GETTER_PLACES: ((get: string) => string)[] = [
  (get) => `<p>{${get}}</p>`,
  (get) => `<p>a {${get}} b</p>`,
  (get) => `<p><b>k</b>{${get}}</p>`,
  (get) => `<p title={${get}}>t</p>`,
  (get) => `<p class={${get}}>t</p>`,
  (get) => `<input value={${get}} />`,
  (get) => `<Around>{${get}}</Around>`,
  (get) => `<Slot el={${get}} />`,
  (get) => `<Slot2 render={${get}} />`,
  (get) => `<ul>{ROWS.map((r) => <li>{r}{${get}}</li>)}</ul>`,
  (get) => `<button onClick={hitter(${get})}>t</button>`,
  (get) => `<button onClick={() => hit(${get}())}>t</button>`,
]

const chosen = 'const chosen = computed(() => props.h)'

/** A handler that somebody else chooses: the next event runs the one of then. */
export const HANDLERS: Source[] = [
  from('props.h'),
  from('props?.h'),
  from("props['h']"),
  from('(props as any).h'),
  from('props.h!'),
  from('props.on.h'),
  from('p.h', '', { params: 'p' }),
  from('own.h', "const [own] = splitProps(props, ['h'])"),
  from('press', 'const press = props.h'),
  from('press', 'const first = props.h; const press = first'),
  from('press', 'const press = props.h ?? stop'),
  from('props.h ?? stop'),
  from('props.h || stop'),
  from('c() && props.h'),
  from('c() ? props.h : undefined'),
  from('c() ? stop : null'),
  from('props.c ? stop : props.h'),
  from('chosen()', chosen),
  from('chosen', chosen),
]

/** Where it stands. */
export const HANDLER_PLACES: ((h: string) => string)[] = [
  (h) => `<button onClick={${h}}>t</button>`,
  (h) => `<button onScroll={${h}}>t</button>`,
  (h) => `<button {...{ onClick: ${h} }}>t</button>`,
  (h) => `<Press onClick={${h}} />`,
  (h) => `<Press2 onClick={${h}} />`,
  (h) => `<div>{YES ? <button onClick={${h}}>t</button> : null}</div>`,
  (h) => `<div>{x() !== 'q' ? <button onClick={${h}}>t</button> : null}</div>`,
  (h) => `<ul>{ROWS.map((r) => <li><button onClick={${h}}>{r}</button></li>)}</ul>`,
  (h) => `<Around><button onClick={${h}}>t</button></Around>`,
]

/** How the component is written, `a` being its parameter and `b` its body. */
export const SHAPES: ((a: string, b: string) => string)[] = [
  (a, b) => `function Comp(${a}) { ${b} }`,
  (a, b) => `const Comp = (${a}) => { ${b} }`,
  (a, b) => `const Comp = function (${a}) { ${b} }`,
  (a, b) => `const Comp: Component = (${a}) => { ${b} }`,
  (a, b) => `const Comp = ((${a}) => { ${b} }) as Component`,
  (a, b) => `const Comp = defineComponent((${a}) => { ${b} })`,
  (a, b) => `const Comp = defineComponent(function Named(${a}) { ${b} })`,
  (a, b) => `const Comp = same((${a}) => { ${b} })`,
  (a, b) => `const Comp = same(same(function (${a}) { ${b} }))`,
  (a, b) => `const Comp = Object.assign((${a}) => { ${b} }, { displayName: 'C' })`,
  (a, b) => `function Comp(q) { const Inner = (${a}) => { ${b} }; return <Inner {...q} /> }`,
]

/** Read once, as `reactivity-rules.md` says: the form, and what it is called there. */
export const ONCE: [name: string, form: Source, place?: (e: string) => string][] = [
  ['a destructured parameter', from('x2', '', { params: '{ x: x2 }' })],
  ['a parameter with a default', from('x2', '', { params: "{ x: x2 = 'd' }" })],
  ['the rest of a parameter', from('others.x', '', { params: '{ c: c2, ...others }' })],
  ['destructured props', from('x2', 'const { x: x2 } = props')],
  ['a destructured object of the props', from('b', 'const { b } = props.a')],
  ['`let`', from('v', 'let v = props.x')],
  ['a signal called in the body', from('v', 'const v = x()')],
  ['a copy of the props', from('copy.x', 'const copy = { ...props }')],
  ['a field of a store', from('store.x')],
  ['a getter of a plain object', from('o.v', 'const o = { get v() { return x() } }')],
  ['a handler that a call makes', from('x()'), (e) => `<button onClick={hitWith(${e})}>t</button>`],
  ['a call spread on a component', from('x()'), (e) => `<Show1 {...asProps(${e})} />`],
]

const HELPERS = `
function Show1(q) { return <i data-c={q.v}>{q.v}</i> }
function ShowData(q) { return <i>{q['data-v']}</i> }
function ShowIn(q) { return <i>{String(q.o.v)}</i> }
function Press(q) { return <button onClick={() => { if (q.onClick) q.onClick() }}>t</button> }
function Press2(q) { return <button onClick={q.onClick}>t</button> }
function Around(q) { return <section>{q.children}</section> }
function Slot(q) { return <section>{q.el}</section> }
function Slot2(q) { return <section>{() => q.render()}</section> }
`

/** The whole file: helpers, the component, and an `App` that gives it live props. */
export function write(
  { read, setup = '', params = 'props', block }: Source,
  expression: (s: string) => string,
  place: (e: string) => string,
  shape: (a: string, b: string) => string,
): string {
  const jsx = place(expression(read))
  const body = block === undefined ? `${setup}; return ${jsx}` : `${setup}; if (YES) { ${block}; return ${jsx} } return null`

  return `import { signal, computed, createStore } from '@pyreon/reactivity'
import { defineComponent, splitProps, mergeProps, useContext, Show, For } from '@pyreon/core'
import { known } from './known'
${HELPERS}
${shape(params, body)}
function App() { return <Comp x={x()} data-x={x()} c={c()} a={{ b: x() }} f={() => x()} h={PRESSED[x()]} on={{ h: PRESSED[x()] }} /> }
`
}
