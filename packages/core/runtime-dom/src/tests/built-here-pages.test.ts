/**
 * Pages that change something between two elements, and what the compiler shows for them.
 *
 * The compiler leaves an element for its mount only when nobody can tell: everything live in
 * it is a signal that the file makes (`compiler/src/built-here.ts`). So each page here changes
 * something in a way that is easy to overlook: with `new`, with a function under another name,
 * in a getter, in a component in front of it. The same page without the compiler is what is
 * right, because there `{now()}` runs where it stands.
 */
import * as core from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { backends, type Compile, evalApp, type Scope, type Target } from './_compiled-app'

/** What the pages import. Everything counts in one `total`, so an element that is built too late shows it. */
function otherModule(): Scope {
  let total = 0
  const seen = new Set<string>()
  const add = (x: any): number => (total += Number(x?.v ?? x ?? 1))
  const items = [
    { id: 1, v: 1, g: 'a', t: ['p', 'q'] },
    { id: 2, v: 2, g: 'a', t: ['q'] },
    { id: 3, v: 3, g: 'b', t: ['p'] },
  ]

  return {
    items,
    add,
    now: () => `T${total}`,
    fmt: (x: unknown) => `[${typeof x === 'object' ? JSON.stringify(x) : x}]`,
    isNew: (g: string) => !seen.has(g) && seen.add(g) !== undefined,
    known: () => `K${[...seen].join('')}`,
    Entry: class {
      at: number

      constructor(x: unknown) {
        this.at = add(x)
      }

      static bump(x: unknown): void {
        add(x)
      }
    },
    tag: (_: unknown, x: unknown) => add(x),
    store: {
      get next() {
        return add(1)
      },
      set val(x: number) {
        add(x)
      },
      bump: add,
      replace: () => String(add(1)),
      at: add,
      get total() {
        return total
      },
      label: () => `S${total}`,
    },
    *counted(list: unknown[]) {
      for (const x of list) {
        add(1)
        yield x
      }
    },
    each: (list: unknown[], f: (x: unknown) => unknown) => list.map((x) => f(x)),
    /** Another file with a loop, that calls what it is given. */
    loop: (f: (...args: unknown[]) => unknown) => {
      const sum = { n: 0 }

      return items.map((i) => {
        sum.n += i.v
        add(i)

        return f(i, sum)
      })
    },
    /** A handler that is made by a call. */
    handler: () => (add(1), () => {}),
    mySignal: (v: number) => () => add(v),
    setup: (f: (x: unknown) => unknown) => items.map((i) => (add(i), f(i))),
    Load: () => (add(10), null),
    Up: () => core.h('i', {}, `up ${add(1)}`),
    Pass: (p: { children: unknown }) => p.children,
    Named: (p: { title: string }) => core.h('li', {}, () => p.title),
  }
}

const IMPORTS = `import { add, now, fmt, isNew, known, Entry, tag, store, counted, each, loop, items, handler, mySignal, setup, Load, Up, Pass, Named } from './x'\nimport { computed, signal } from '@pyreon/reactivity'\nimport { splitProps } from '@pyreon/core'\n`

type Page = [name: string, source: string]

const app = (body: string): string => `const App = () => { ${body} }`
const rows = (row: string, before = ''): string => app(`${before}const all = items.map((i) => { ${row} }); return <ul>{all}</ul>`)
const loop = (body: string, before = ''): string => app(`${before}const all = []; ${body}; return <ul>{all}</ul>`)

const SAME: Page[] = [
  // In a fragment, which waits for its mount with all that calls: `IN_FRAGMENT`, `WARNED`.
  ['a value in a fragment', rows('add(i); n += i.v; return <><li>{n}</li><li title={n}>x</li></>', 'let n = 0; ')],
  ['a call in front of a fragment', rows('const k = add(i); return <><li>{k}</li><b>y</b></>')],

  // What stands above the row, and changes something of another module.
  ['a call', rows('add(i); return <li>{now()}</li>')],
  ['new', rows('new Entry(i); return <li>{now()}</li>')],
  ['new in a const', rows('const e = new Entry(i); return <li>{now()}{e.at}</li>')],
  ['a template literal with a tag', rows('tag`${i}`; return <li>{now()}</li>')],
  ['one in a const', rows('const k = tag`${i}`; return <li title={k}>{now()}</li>')],
  ['a setter', rows('store.val = i.v; return <li>{now()}</li>')],
  ['a method', rows('const k = store.bump(i.v); return <li>{now()}{k}</li>')],
  ['a static method', rows('Entry.bump(i.v); return <li>{now()}</li>')],
  ['an optional call', rows('const k = add?.(i); return <li>{now()}{k}</li>')],
  ['an optional method', rows('store?.bump?.(i.v); return <li>{now()}</li>')],
  ['a method in brackets', rows("const k = store['bump'](i.v); return <li>{now()}{k}</li>")],
  ['a function in a comma expression', rows('const k = (0, add)(i); return <li>{now()}{k}</li>')],
  ['a call in a template literal', rows('const k = `${add(i)}`; return <li title={k}>{now()}</li>')],
  ['the default of a destructured const', rows('const { zz = add(i) } = i; return <li>{now()}{zz}</li>')],
  ['the default of a parameter', app('const all = items.map((i, k, l, z = add(i)) => <li>{now()}{z}</li>); return <ul>{all}</ul>')],
  ['the default of a destructured parameter', app('const all = items.map(({ v, z = add(v) }) => { return <li>{now()}{z}</li> }); return <ul>{all}</ul>')],
  ['a static block', rows('class Q { static { add(i) } } return <li>{now()}</li>')],
  ['types around it', rows('n!++; (add as any)(i); return (<li>{fmt(n)}{now()}</li>) as any', 'let n = 0; ')],

  // A function that somebody else calls.
  ['a function given to map()', rows('const k = i.t.map(isNew); return <li title={fmt(k)}>{known()}</li>')],
  ['given to filter()', rows('const k = i.t.filter(isNew); return <li>{known()}{k.length}</li>')],
  ['given to forEach()', rows('i.t.forEach(isNew); return <li>{known()}</li>')],
  ['given to replace()', rows('const k = i.g.replace(/./, add); return <li title={k}>{now()}</li>')],
  ['written in replace()', rows("const k = 'x'.replace('x', () => add(i)); return <li>{now()}{k}</li>")],
  ['one of the component, given to every()', rows('const k = i.t.every(mark); return <li>{fmt(n)}{fmt(k)}</li>', 'let n = 0; const mark = (x) => { n++; return true }; ')],
  ['in an object', rows('const o = { add }; o.add(i); return <li>{now()}</li>')],
  ['in a list', rows('const o = [store]; o[0].bump(i.v); return <li>{now()}</li>')],
  ['under the name of a built-in', rows('const k = box.slice(i); return <li>{now()}{k}</li>', 'const box = { slice: (x) => add(x) }; ')],
  ['under the name of a signal', app('const mark = signal(0); const f = () => { let n = 0; const mark = () => { n++; return n }; return items.map((i) => { const k = mark(); return <li>{fmt(n)}{k}</li> }) }; return <ul>{f()}{mark()}</ul>')],
  ['under the name of a parameter', app('const go = (x) => x; const f = (go) => items.map((i) => { const k = go(i); return <li>{now()}{k}</li> }); return <ul title={go(1)}>{f(add)}</ul>')],
  ['a variable that gets another function', rows('const k = go(i); return <li>{now()}{k}</li>', 'let go = (x) => x; go = add; ')],

  // A function that makes the row. Who calls it, and when?
  ['a row function given to map()', app('let n = 5; const row = (i) => <li>{fmt(n)}</li>; const all = items.map(row); n = 0; return <ul>{all}</ul>')],
  ['a row function', rows('n++; return row(i)', 'let n = 0; const row = (i) => <li>{fmt(n)}</li>; ')],
  ['one given to an import', rows('n++; return each([i], row)', 'let n = 0; const row = (i) => <li>{fmt(n)}</li>; ')],
  ['one in an object', rows('n++; return row.a(i)', 'let n = 0; const row = { a: (i) => <li>{fmt(n)}</li> }; ')],
  ['a method of an object', rows('n++; return row.a(i)', 'let n = 0; const row = { a(i) { return <li>{fmt(n)}</li> } }; ')],
  ['one from a table', rows('n++; return cells[i.g](i)', 'let n = 0; const cells = { a: (i) => <li>{fmt(n)}</li>, b: (i) => <b>{fmt(n)}</b> }; ')],
  ['one that is called where it stands', rows("n += i.v; return (() => { switch (i.g) { case 'a': return <li>{fmt(n)}</li>; default: return <b>{fmt(n)}</b> } })()", 'let n = 0; ')],
  ['one that a function returns', rows("n++; return row('x')(i)", 'let n = 0; const row = (c) => (i) => <li class={c}>{fmt(n)}</li>; ')],
  ['one in a let', rows('n++; return row(i)', 'let n = 0; let row; row = (i) => <li>{fmt(n)}</li>; ')],
  ['one with call()', rows('n++; return row.call(null, i)', 'let n = 0; const row = (i) => <li>{fmt(n)}</li>; ')],
  ['one with a second name', rows('n++; return go(i)', 'let n = 0; const row = (i) => <li>{fmt(n)}</li>; const go = row; ')],
  ['one with the name of a component', rows('n++; return Row(i)', 'let n = 0; const Row = (i) => { const e = <li>{fmt(n)}</li>; return e }; ')],
  ['one with the name of a hook', rows('n++; return useRow(i)', 'let n = 0; const useRow = (i) => { const e = <li>{fmt(n)}</li>; return e }; ')],
  ['one that is exported', `export const row = (i) => <li>{now()}</li>\n${app('return <ul>{loop(row)}</ul>')}`],
  ['a function declaration that is exported', `export function row(i) { return <li>{now()}</li> }\n${app('return <ul>{loop(row)}</ul>')}`],
  ['one that is exported, and given what counts', `export function row(i, sum) { return <li>{fmt(sum)}</li> }\n${app('return <ul>{loop(row)}</ul>')}`],

  // Where the row goes.
  ['stored by a function of the component', loop('for (const i of items) put(<li>{fmt(n)}</li>)', 'let n = 0; const put = (el) => { all.push(el); n++ }; ')],
  ['stored by one that calls an import', loop('for (const i of items) put(<li>{now()}</li>)', 'const put = (el) => { all.push(el); add(1) }; ')],
  ['stored by a method', app('let n = 0; const list = { all: [], put(el) { this.all.push(el); n++ } }; for (const i of items) list.put(<li>{fmt(n)}</li>); return <ul>{list.all}</ul>')],
  ['stored, and something changes in the same call', loop('for (const i of items) all.push(<li>{fmt(n)}</li>, n++)', 'let n = 0; ')],
  ['stored at an index', loop('for (const i of items) all[all.length] = <li>{fmt(all.length)}</li>')],
  ['stored in a list that it reads', loop('for (const i of items) all.push(<li>{fmt(all.length)}</li>)')],
  ['next to a list that it reads', loop('for (const i of items) { all.push(<li>{fmt(ids)}</li>); ids.push(i.id) }', 'const ids = []; ')],
  ['in an object', app('let n = 0; const all = items.map((i) => { n++; return { e: <li>{fmt(n)}</li> } }); return <ul>{all.map((x) => x.e)}</ul>')],
  ['the result of reduce()', app('const all = items.reduce((a, i) => [...a, <li>{fmt(a.length)}</li>], []); return <ul>{all}</ul>')],
  ['the list of reduce()', app('let n = 0; const all = items.reduce((a, i) => { n += i.v; a.push(<li>{fmt(n)}</li>); return a }, []); return <ul>{all}</ul>')],

  // An object that has two names.
  ['a spread object', rows('const row = { ...s, i }; row.sum.n += i.v; return <li>{fmt(s.sum.n)}</li>', 'const s = { sum: { n: 0 } }; ')],
  ['an object in a list', rows('const p = [s, i]; p[0].n += i.v; return <li>{fmt(s)}</li>', 'const s = { n: 0 }; ')],

  // Loops, and other rounds.
  ['a generator in the loop', loop('for (const i of counted(items)) all.push(<li>{now()}</li>)')],
  ['a generator that makes the rows', app('const all = function* () { for (const i of items) { add(i); yield <li>{now()}</li> } }; return <ul>{[...all()]}</ul>')],
  ['one whose reader changes something', loop('for (const e of make()) { all.push(e); add(1) }', 'const make = function* () { for (const i of items) yield <li>{now()}</li> }; ')],
  ['while', loop('while (q.length) { const x = q.pop(); all.push(<li>{fmt(q)}{x}</li>) }', 'const q = [1, 2, 3]; ')],
  ['while with a call in the condition', loop('while ((x = q.shift())) all.push(<li>{fmt(x)}</li>)', 'const q = [1, 2, 3]; let x; ')],
  ['a regular expression that remembers', loop("while (re.exec('abc')) all.push(<li>{fmt(re.lastIndex)}</li>)", 'const re = /./g; ')],
  ['Array.from()', app('let n = 0; const all = Array.from(items, (i) => { n++; return <li>{fmt(n)}</li> }); return <ul>{all}</ul>')],
  ['flatMap()', app('let n = 0; const all = items.flatMap((i) => { n++; return [<li>{fmt(n)}</li>, <b>{fmt(n)}</b>] }); return <ul>{all}</ul>')],
  ['a condition that calls', rows('if (isNew(i.g)) return <li>{known()}</li>; return <b>{known()}</b>')],

  // Not a row.
  ['a call below', app('const el = <li>{now()}</li>; add(1); return <ul>{el}</ul>')],
  ['a call below, and a method in the element', app('const el = <li>{store.label()}</li>; store.bump(1); return <ul>{el}</ul>')],
  ['a function of the component below', app('let n = 0; const go = () => { n++ }; const el = <li>{fmt(n)}</li>; go(); return <ul>{el}</ul>')],
  ['a change in finally', app('let n = 0; const make = () => { try { return <li>{fmt(n)}</li> } finally { n++ } }; return <ul>{make()}</ul>')],
  ['finally in what the component returns', app('let n = 0; return () => { try { return <li>{fmt(n)}</li> } finally { n++ } }')],
  ['a change in a neighbour', app('let n = 0; return <ul><li>{fmt(n)}</li>{(n++, null)}</ul>')],

  // The shape of the row.
  ['only an attribute', rows('n++; return <li title={fmt(n)}>x</li>', 'let n = 0; ')],
  ['spread attributes', rows('n++; return <li {...at(n)}>x</li>', "let n = 0; const at = (x) => ({ title: 't' + x }); ")],
  ['elements in it', rows('n++; return <li><b>{fmt(n)}</b><i title={fmt(n)}>{n}</i></li>', 'let n = 0; ')],
  ['two arms', rows('n++; return i.v > 1 ? <li>{fmt(n)}</li> : <b>{fmt(n)}</b>', 'let n = 0; ')],
  ['one arm', rows('n++; return i.v > 1 && <li>{fmt(n)}</li>', 'let n = 0; ')],

  // What changes something, and does not look like it.
  ['a getter', rows('const k = store.next; return <li title={k}>{now()}</li>')],
  ['a getter, destructured', rows('const { next } = store; return <li title={next}>{now()}</li>')],
  ['toString()', rows('const k = `${c}`; return <li title={k}>{now()}</li>', 'const c = { toString: () => String(add(1)) }; ')],
  ['an iterator', loop('for (const i of g) all.push(<li>{now()}</li>)', 'const g = counted(items); ')],
  ['a lexer with a position', loop('for (const t of lex) all.push(<li>{fmt(lex.at)}{fmt(t)}</li>)', 'const lex = { at: 0, *[Symbol.iterator]() { while (lex.at < 3) yield ++lex.at } }; ')],
  ['a component that another file calls like a function', `export const Row = () => { const el = <li>{now()}</li>; return el }\n${app('return <ul>{loop(Row)}</ul>')}`],
  ['a component given to map()', `const Row = (i) => { add(i); const el = <li>{now()}</li>; return el }\n${app('return <ul>{items.map(Row)}</ul>')}`],

  // A function of the file counts like any other, whatever is in it.
  ['a function that calls an import', rows('go(i); return <li>{now()}</li>', 'const go = (x) => { add(x) }; ')],
  ['one that gets another value', rows('go(i); return <li>{now()}</li>', 'let go = (x) => x; go = add; ')],
  ['one that reads a getter', rows('go(); return <li>{now()}</li>', 'const go = () => store.next; ')],
  ['one that calls itself', rows('go(2); return <li>{now()}</li>', 'const go = (n) => (n > 0 ? go(n - 1) : add(1)); ')],

  // The element counts itself, and something else is there first, or reads it.
  ['two neighbours that count', app('return <ul>{<li>{add(1)}</li>}{<li>{add(1)}</li>}</ul>')],
  ['two that count, and swap their places', app('const a = <li>{add(1)}</li>; const b = <li>{add(1)}</li>; return <ul>{b}{a}</ul>')],
  ...(['(n += i.v)', 'add(i)'] as const).flatMap((counts): Page[] => {
    const all = `let n = 0; const all = items.map((i) => <li>{i.g}{${counts}}</li>)`
    const by = counts === 'add(i)' ? 'an import' : 'the JSX'

    return [
      [`counted by ${by}, reversed`, app(`${all}; return <ul>{all.reverse()}</ul>`)],
      [`counted by ${by}, sorted`, app(`${all}; const order = [2, 0, 1]; return <ul>{order.map((k) => all[k])}</ul>`)],
      [`counted by ${by}, filtered`, app(`${all}; return <ul>{all.filter((_, k) => k > 0)}</ul>`)],
      [`counted by ${by}, the sum above it`, app(`${all}; return <ul><b>{now()}{fmt(n)}</b>{all}</ul>`)],
    ]
  }),
  ['a signal that the call sets, read below', app("const n = signal(1); const go = () => { n.set(2); return 'x' }; const el = <li>{go()}</li>; const at = 'v' + n(); return <ul title={at}>{el}</ul>")],
  ['a condition on it', app("const n = signal(0); const go = () => { n.set(2); return 'x' }; const el = <li>{go()}</li>; if (n()) return <ul><b>yes</b>{el}</ul>; return <ul>{el}</ul>")],
  ['a signal, set in a function in the element', app("const n = signal(1); const go = () => { n.set(2); return 'x' }; const el = <li>{() => go()}</li>; return <ul><b>{() => n()}</b>{el}</ul>")],
  ['a computed over another module', app("const n = computed(() => now()); const el = <li>{add(1)}</li>; const at = n(); return <ul title={at}>{el}</ul>")],
  ['a list that the call fills', app("const s = [7]; const go = () => { s.push(1); return 'x' }; const el = <li>{go()}</li>; const [, b] = s; return <ul title={'v' + b}>{el}</ul>")],
  ['a value behind the call, in the same element', app("const s = { n: 1 }; const go = () => { s.n = 2; return 'x' }; const el = <li>{go()}<i>{'v' + s.n}</i></li>; return <ul>{el}</ul>")],

  // Next to a signal the text runs again, and it is the first run that counts here.
  ['a total times a signal', rows('n += i.v; return <li>{n * rate()}</li>', 'let n = 0; const rate = signal(2); ')],
  ['a total in a string with a signal', rows('n += i.v; return <li title={`${n} ${unit()}`}>{`${n} ${unit()}`}</li>', "let n = 0; const unit = signal('kg'); ")],
  ['a total in a condition on a signal', rows('n += i.v; return <li>{unit() ? n : 0}</li>', "let n = 0; const unit = signal('kg'); ")],
  ['a total of another module, times a signal', rows('add(i); return <li>{store.total * rate()}</li>', 'const rate = signal(2); ')],
]

/** What else is live, and can be different at the mount: a component in front of it changes `store.total`. */
const LIVE: [name: string, value: string][] = [
  ['a value next to a signal', '`${store.total} ${unit()}`'],
  ['a value times a signal', 'store.total * rate()'],
  ['a value behind a condition on a signal', 'rate() ? store.total : 0'],
  ['a call', 'now()'],
  ['a computed over a plain value', 'total()'],
  ['a computed over a value and a signal', 'label()'],
  ['a method of a signal', 'rate.peek() + store.total'],
  ['a list next to a signal', '`${log} ${unit()}`'],
  ['a method of a value', 'store.total.toFixed(1)'],
]

const SIGNALS = "const unit = signal('kg'), rate = signal(1), log = []; const total = computed(() => store.total), label = computed(() => `${store.total} ${unit()}`); "
const Fill = (value: string): string => (value.includes('log') ? '<b ref={() => { log.push(1) }}>r</b>' : '<Load/>')

/** Where something can run between an element and its mount. `EL` reads a value next to a signal. */
const BETWEEN: Page[] = [
  ['a component in front of it', app('const el = EL; return <ul><Load/>{el}</ul>')],
  ['one in front of the rows', app('const all = items.map((i) => EL); return <div><Load/><ul>{all}</ul></div>')],
  ['one in a component beside it', app('const el = EL; return <ul><Pass><Load/></Pass>{el}</ul>')],
  ['one in front, and it is in a component', app('const el = EL; return <ul><Load/><Pass>{el}</Pass></ul>')],
  ['one in a kept element, read beside it', app('const el = <b><Up/></b>; return <ul>EL{el}</ul>')],
  ['one in a kept element, read in another one', app('const el = <b><Up/></b>; const at = EL; return <ul>{at}{el}</ul>')],
  ['a call that makes a handler', app('const el = <button onClick={handler()}>go</button>; return <ul>EL{el}</ul>')],
  ['a method with the name of a built-in one', app("const el = EL; const s = store; s.replace('a', 'b'); return <ul>{el}</ul>")],
  ['another one, in the row', app('const s = store; const all = items.map((i) => { s.at(1); return EL }); return <ul>{all}</ul>')],
  ['a getter', app('const el = EL; const id = store.next; return <ul>{id}{el}</ul>')],
  ['a getter in the row', app('const all = items.map((i) => { const id = store.next; return EL }); return <ul>{all}</ul>')],
  ['an await', `const Late = async () => { const el = EL; await 0; add(1); return <ul>{el}</ul> }\n${app('return <Late/>')}`],
  ['a write through another name', app('const s = store; const el = EL; s.val = 7; return <ul>{el}</ul>')],
  ['a write through a destructured name', app('const all = { store }; const el = EL; const { store: s } = all; s.val = 7; return <ul>{el}</ul>')],
  ['a loop', app('const el = EL; for (let k = 0; k < 2; k++) store.val = 1; return <ul>{el}</ul>')],
  ['a ref', app('const el = EL; return <ul><b ref={() => { add(9) }}>r</b>{el}</ul>')],
  ['a ref with a name', app('const mark = () => { add(9) }; const el = EL; return <ul><b ref={mark}>r</b>{el}</ul>')],
  ['the ref of a kept element', app('const mark = () => { add(9) }; const el = <b ref={mark}>r</b>; return <ul>EL{el}</ul>')],
  ['a function that is named signal', app('const make = (signal) => { const next = signal(1); const el = <li>{next()}</li>; next(); return el }; return <ul>{make(mySignal)}</ul>')],
  ['one, in the row', app('const make = (signal) => { const next = signal(1); return items.map((i) => { next(); return <li>{next()}</li> }) }; return <ul>{make(mySignal)}</ul>')],
  ['a computed that changes something', app('const next = computed(() => add(1)); const el = EL; next(); return <ul>{el}</ul>')],
  ['the rows of a function with a capital name', `const Rows = setup((i) => { const el = <li>{store.total * signal(1)()}</li>; return el })\n${app('return <ul>{Rows}</ul>')}`],
  ['a spread of an iterator', app('const it = { *[Symbol.iterator]() { yield store.next } }; const el = EL; const v = [...it]; return <ul>{el}</ul>')],
  ['an enum', app('const el = EL; enum E { A = add(1) } return <ul>{el}</ul>')],
  ['a template string', app('const el = EL; const o = { toString: () => String(add(1)) }; const v = `${o}`; return <ul title={v}>{el}</ul>')],
  ['the parent, in another prop', `const Row = (props) => { const el = <li>{props.n}</li>; props.up; return <ul>{el}</ul> }\n${app('return <Row n={store.total} up={add(1)}/>')}`],
].map(([name, source]) => [name!, source!.replaceAll('EL', '<li>{`${store.total} ${unit()}`}</li>').replace(/(?:App =|async) \(\) => \{ /, (start) => start + SIGNALS)])

/**
 * The parent hands a value over that the call changes. With the compiler a prop follows it,
 * so the page is the one of 0.59, and not the one without the compiler.
 */
const PROPS: [name: string, setup: string][] = [
  ['a prop', ''],
  ['the rest of the props', "const [, rest] = splitProps(props, ['next']); "],
  ['a const from a prop', 'const n = props.n; '],
]

/**
 * Hydrated, a kept element is built where it is placed, and its call runs then. What stands
 * next to that place shows the result, as the server did: a signal is followed, and an
 * attribute is read below the content.
 */
const HYDRATED: [...Page, page: string][] = [
  ['a signal in an attribute, next to a fragment', app("const n = signal(1); const go = () => { n.set(2); return 'x' }; const el = <><li>{go()}</li></>; return <ul title={'v' + n()}>{el}</ul>"), '<ul title="v2"><li>x</li></ul>'],
  ['a signal in an attribute', app("const n = signal(1); const go = () => { n.set(2); return 'x' }; const el = <li>{go()}</li>; return <ul title={'v' + n()}>{el}</ul>"), '<ul title="v2"><li>x</li></ul>'],
  ['a signal that is not followed', app("const n = signal(1); const go = () => { n.set(2); return 'x' }; const el = <li>{go()}</li>; return <ul title={'v' + n.peek()}>{el}</ul>"), '<ul title="v2"><li>x</li></ul>'],
  ['a computed over another module', app("const n = computed(() => now()); const el = <li>{add(1)}</li>; return <ul title={'v' + n()}>{el}</ul>"), '<ul title="vT1"><li>1</li></ul>'],
  ['the sum of the rows', app('let n = 0; const all = items.map((i) => <li>{add((n += i.v))}</li>); return <ul title={fmt(n)}>{all}</ul>'), '<ul title="[6]"><li>1</li><li>4</li><li>10</li></ul>'],
  ['the sum of the rows, turned', app('let n = 0; const all = items.map((i) => <li>{add(i)}</li>); return <ul title={fmt(now())}>{all.map((x) => x)}</ul>'), '<ul title="[T6]"><li>1</li><li>3</li><li>6</li></ul>'],
  ['a list that the rows fill', app("const ids = []; const put = (i) => { ids.push(i.id); return 'x' }; const all = items.map((i) => <li>{put(i)}</li>); return <ul title={ids.join('-')}>{all}</ul>"), '<ul title="1-2-3"><li>x</li><li>x</li><li>x</li></ul>'],
  ['a prop', `const Row = (props) => { const el = <li>{props.next()}</li>; return <ul title={'v' + props.n}>{el}</ul> }\n${app("const n = signal(1); const next = () => { n.set(2); return 'x' }; return <Row next={next} n={n()} />")}`, '<ul title="v2"><li>x</li></ul>'],
]

/**
 * A list, a string or a number of the component, read by a built-in method. Without string
 * templates the server reads every call when the page is rendered, so it reads this one there
 * as well when a function in front of it can change the value.
 */
const BUILT_INS: [...Page, page: string][] = [
  ['changed by a call in front of it', app("const list = [7]; const go = () => { list.push(1); return 'x' }; const el = <li>{go()}</li>; return <ul>{el}<b>{list.join('-')}</b></ul>"), '<ul><li>x</li><b>7-1</b></ul>'],
  ['changed by a call in the same element', app("const list = [7]; const go = () => { list.push(1); return 'x' }; const el = <li>{go()}<b>{String(list.includes(1))}</b></li>; return <ul>{el}</ul>"), '<ul><li>x<b>true</b></li></ul>'],
  ['a number, changed by a call in front of it', app("let n = 7; const go = () => { n = 8; return 'x' }; const el = <li>{go()}</li>; return <ul>{el}<b>{n.toFixed(1)}</b></ul>"), '<ul><li>x</li><b>8.0</b></ul>'],
  ['a path that grows in each row', app("const path = []; const all = items.map((i) => { path.push(i.v); return <li title={path.join('/')}>{path.join('/')}</li> }); return <ul>{all}</ul>"), '<ul><li title="1">1</li><li title="1/2">1/2</li><li title="1/2/3">1/2/3</li></ul>'],
  ['a string that grows in each row with a key', app("let path = ''; const all = items.map((i) => { path += i.v; return <li key={i.v}>{path.slice(0)}</li> }); return <ul>{all}</ul>"), '<ul><li>1</li><li>12</li><li>123</li></ul>'],
]

/**
 * A child of a fragment, and of any other parent that is no template, is built at its mount in the browser, as in 0.59 (`shown`). The server
 * renders it where the JSX stands, so a page without client code is right.
 */
const IN_FRAGMENT: [...Page, shown: string][] = [
  ['rows', rows('n++; return <><li>{fmt(n)}</li></>', 'let n = 0; '), '[3] [3] [3]'],
  ['rows of two', rows('n++; return <><li>{fmt(n)}</li><li title={fmt(n)}>x</li></>', 'let n = 0; '), '[3] x [3] x [3] x'],
  ['a kept one', app('let n = 1; const el = <><li>{fmt(n)}</li></>; n = 2; return <ul>{el}</ul>'), '[2]'],
  ['one behind a component', app('const el = <><Load/><li>{now()}</li></>; return <ul>{el}</ul>'), 'T10'],
  ['the root, behind a component', app('return <><Load/><li>{now()}</li></>'), 'T10'],
  ['a kept one that is placed behind a component', app('const el = <><li>{now()}</li></>; return <ul><Load/>{el}</ul>'), 'T10'],
  ['in a fragment', app('const el = <><><li>{now()}</li></></>; return <ul><Load/>{el}</ul>'), 'T10'],
  ['in the content of a component', app('let n = 1; const el = <Pass><><li>{fmt(n)}</li></></Pass>; n = 2; return <ul>{el}</ul>'), '[2]'],
  // Every other parent that is no template of its own.
  ['an element with a key', rows('n++; return <ul key={i.id}><li>{fmt(n)}</li></ul>', 'let n = 0; '), '[3] [3] [3]'],
  ['an element with a key, a plain value', rows('n++; const other = () => { n = 9 }; return <ul key={i.id} onClick={other}><li>{n}</li></ul>', 'let n = 0; '), '3 3 3'],
  ['an element with a spread', app('let n = 1; const rest = { id: 1 }; const el = <Pass><ul {...rest}><li>{fmt(n)}</li></ul></Pass>; n = 2; return <ul>{el}</ul>'), '[2]'],
  ['a component with two children', rows('n++; return <Pass><li>{fmt(n)}</li><li>x</li></Pass>', 'let n = 0; '), '[3] x [3] x [3] x'],
  ['a component with a text', rows('n++; return <Pass>text <li>{fmt(n)}</li></Pass>', 'let n = 0; '), '[3] [3] [3]'],
  ['a component with a space', rows('n++; return <Pass> <li>{fmt(n)}</li></Pass>', 'let n = 0; '), '[3] [3] [3]'],
  ['a component with a space that does not break', rows('n++; return <Pass>\u00a0<li>{fmt(n)}</li></Pass>', 'let n = 0; '), '[3] [3] [3]'],
  ['a component with a mark that has no width', rows('n++; return <Pass>\ufeff<li>{fmt(n)}</li></Pass>', 'let n = 0; '), '[3] [3] [3]'],
  ['a component with a comment', rows('n++; return <Pass>{/* x */}<li>{fmt(n)}</li></Pass>', 'let n = 0; '), '[3] [3] [3]'],
  ['a <Show> with two children', rows('n++; return <Show when={true}><li>{fmt(n)}</li><li>x</li></Show>', 'let n = 0; '), '[3] x [3] x [3] x'],
]

const LIST = '<li>{all}</li>'

/** The rows of three items, two in each group. `change` runs when a group is full. */
const groups = (change: string, before = ''): string =>
  app(`${before}const out = []; let all = []; for (const i of items) { all.push(i.id); if (all.length === 2) { out.push(${LIST}); ${change} } } out.push(${LIST}); return <ul>{out}</ul>`)

const kept = (el: string, more = ''): string => app(`const all = [1, 2], s = signal('s'); ${more}const el = ${el}; all.length = 0; return <ul>{el}</ul>`)

/** `h()` takes what is in a list, so the list can be used again after the JSX. */
const LISTS: Page[] = [
  ['emptied by its length', groups('all.length = 0')],
  ['emptied by a method', groups('all.splice(0)')],
  ['turned', groups('all.reverse()')],
  ['one taken out', groups('all.pop()')],
  ['emptied by a function', groups('flush()', 'const flush = () => { all.length = 0 }; ')],
  ['emptied by a second name', groups('same.length = 0', 'let same; ').replace('all.push(', 'same = all; all.push(')],
  ['emptied by a component', app('const all = [1, 2]; const Clear = () => { all.length = 0; return null }; const el = <li>{all}</li>; return <ul><Clear/>{el}</ul>')],
  ['in an object', app("const o = { all: [1, 2] }; const el = <li>{o.all}</li>; o.all.length = 0; return <ul>{el}</ul>")],
  ['next to a signal', kept('<li>{all} {s()}</li>')],
  ['next to a signal in an attribute', kept('<li title={s()}>{all}</li>')],
  // An element that stands in one that would wait.
  ['in an element in a const', kept('<li>{inner}</li>', 'const inner = <b>{all}</b>; ')],
  ['in an element in a const, next to a signal', kept('<li title={s()}>{inner}</li>', 'const inner = <b>{all}</b>; ')],
  ['in an element in braces', kept('<li>{<b>{all}</b>}</li>')],
  ['in an element in a list', kept('<li>{[<b>{all}</b>, s()]}</li>')],
  ['in an element in a condition', kept('<li>{items && <b>{all}</b>}</li>')],
]

/** Not right, as in 0.59. The compiler warns about these (`variable-read-late`). */
const WARNED: [...Page, shown: string][] = [
  ['a key', rows('n++; return <li key={i.id}>{fmt(n)}</li>', 'let n = 0; '), '[3] [3] [3]'],
  ['braces in a fragment', rows('n++; return <>{<li>{fmt(n)}</li>}</>', 'let n = 0; '), '[3] [3] [3]'],
  ['a condition in a fragment', rows('n++; return <>{n > 1 ? <li>{fmt(n)}</li> : <li>one</li>}</>', 'let n = 0; '), '[3] [3] [3]'],
  ['a list in a fragment', rows('n++; return <>{i.t.map((x) => <li title={x}>{fmt(n)}</li>)}</>', 'let n = 0; '), '[3] [3] [3] [3]'],
  ['the content of a component', rows('n++; return <Pass><li>{fmt(n)}</li></Pass>', 'let n = 0; '), '[3] [3] [3]'],
  ['a prop of a component', rows('n++; return <Named title={fmt(n)} />', 'let n = 0; '), '[3] [3] [3]'],
  ['a component in the row', rows('n++; return <li>{fmt(n)}<Pass>x</Pass></li>', 'let n = 0; '), '[3]x [3]x [3]x'],
]

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0)) close()
  vi.restoreAllMocks()
})

function built(compile: Compile, source: string, target: Target): () => unknown {
  const code = compile(IMPORTS + source, target).replace(/^export (?=const|function)/gm, '')

  return evalApp(code, { ...otherModule(), computed, signal })
}

const shown = (host: Element): string => host.innerHTML.replace(/<!--[^>]*-->/g, '')
const texts = (host: Element): string => [...host.querySelectorAll('li')].map((li) => li.textContent).join(' ')

function onClient(compile: Compile, source: string): Element {
  const host = document.createElement('div')
  open.push(dom.mount(core.h(built(compile, source, 'client') as never, {}), host))

  return host
}

async function onServer(compile: Compile, source: string, target: Target = 'templates'): Promise<Element> {
  const host = document.createElement('div')
  host.innerHTML = await server.renderToString(core.h(built(compile, source, target) as never, {}))

  return host
}

const withoutCompiler: Compile = (source) => source
const settled = (): Promise<void> => new Promise((done) => setTimeout(done))

describe.each(backends)('%s: a page that changes something between its elements', (_name, compile) => {
  it.each(SAME)('is the same as without the compiler: %s', async (_what, source) => {
    const right = shown(onClient(withoutCompiler, source))
    expect(right).toMatch(/<li/)
    expect(shown(onClient(compile, source))).toBe(right)
    expect(shown(await onServer(compile, source))).toBe(right)
  })

  it.each(LIVE)('reads what is live where it stands, as without the compiler: %s', async (_what, value) => {
    for (const el of [`<li>{${value}}</li>`, `<li title={${value}}>x</li>`]) {
      const source = app(`${SIGNALS}const el = ${el}; return <ul>${Fill(value)}{el}</ul>`)
      const right = shown(onClient(withoutCompiler, source))
      expect(shown(onClient(compile, source))).toBe(right)
      expect(shown(await onServer(compile, source))).toBe(right.replace(/<b>r<.b>/, '<b>r</b>'))
      // In the browser this one waits for the mount: `IN_FRAGMENT`.
      const inFragment = source.replace(el, `<>${el}</>`)
      expect(shown(await onServer(compile, inFragment))).toBe(shown(onClient(withoutCompiler, inFragment)))
    }
  })

  it.each(BETWEEN)('is the same as without the compiler, whatever runs until the mount: %s', async (_what, source) => {
    const right = onClient(withoutCompiler, source)
    const host = onClient(compile, source)
    await settled()
    expect(shown(right)).toMatch(/<li/)
    expect(shown(host)).toBe(shown(right))
  })

  it.each(PROPS)('reads a prop after the call that changes it, as in 0.59: %s', async (_what, setup) => {
    const at = setup.includes('rest') ? 'rest.n' : setup ? 'n' : 'props.n'
    const row = `const Row = (props) => { ${setup}const el = <li>{props.next()}</li>; return <ul title={'v' + ${at}}>{el}</ul> }`
    const page = app("const n = signal(1); const next = () => { n.set(2); return 'x' }; return <Row next={next} n={n()} />")
    for (const source of [`${row}\n${page}`, `${row.replace('<li>{props.next()}</li>', '<><li>{props.next()}</li></>')}\n${page}`]) {
      expect(shown(onClient(compile, source))).toBe('<ul title="v2"><li>x</li></ul>')
      expect(shown(await onServer(compile, source))).toBe('<ul title="v2"><li>x</li></ul>')
    }
  })

  it.each(HYDRATED)('keeps what the server sent when it is hydrated: %s', async (_what, source, page) => {
    expect(shown(onClient(compile, source))).toBe(page)
    const host = await onServer(compile, source)
    expect(shown(host)).toBe(page)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    open.push(dom.hydrateRoot(host, core.h(built(compile, source, 'client') as never, {})))
    expect(shown(host)).toBe(page)
    expect(warn).not.toHaveBeenCalled()
  })

  it.each(BUILT_INS)('reads a built-in method in time, on each kind of server: %s', async (_what, source, page) => {
    expect(shown(onClient(compile, source))).toBe(page)
    for (const target of ['server', 'templates'] as const) {
      const host = await onServer(compile, source, target)
      expect(shown(host), target).toBe(page)
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      open.push(dom.hydrateRoot(host, core.h(built(compile, source, 'client') as never, {})))
      expect(shown(host), target).toBe(page)
      expect(warn, target).not.toHaveBeenCalled()
    }
  })

  it.each(LISTS)('shows what was in a list where the JSX stands: %s', async (what, source) => {
    const right = texts(onClient(withoutCompiler, source))
    expect(right).toMatch(/12/)
    expect(texts(onClient(compile, source))).toBe(right)
    // Known limit, as in 0.59: this one holds an element, so the server reads it when it is placed.
    expect(texts(await onServer(compile, source))).toBe(what === 'in an element in a list' ? 's' : right)
  })

  // Known limit, as in 0.59: next to a component the server can count in another order.
  it('gives each its own id on the server, and counts in the order of the page in the browser', async () => {
    const parts = "import { createContext, createUniqueId, useContext } from '@pyreon/core'\nconst T = createContext('t'); const Kid = () => <i id={createUniqueId()}>k</i>\n"
    const numbers = (host: Element): number[] => {
      const all = [...host.innerHTML.matchAll(/pyreon-(\d+)/g)].map((m) => Number(m[1]))
      return all.map((n) => n - Math.min(...all))
    }
    for (const content of [
      '<p id={createUniqueId()}>a</p><Kid/><p title={createUniqueId()}>b</p>',
      '<Kid/><><p id={createUniqueId()}>{useContext(T)}</p></><Kid/>',
      '<Kid/><p key="p"><b id={createUniqueId()}>b</b></p><Kid/>',
    ]) {
      const source = `${parts}const App = () => <div><Pass>${content}</Pass></div>`
      const page = await onServer(compile, source)
      expect(numbers(page).sort(), content).toEqual([0, 1, 2])
      expect(numbers(onClient(compile, source)), content).toEqual([0, 1, 2])
    }
  })

  it.each(IN_FRAGMENT)('on the server the same as without the compiler, in a fragment and the like: %s', async (_what, source, late) => {
    const right = texts(onClient(withoutCompiler, source))
    expect(right).not.toBe(late)
    expect(texts(onClient(compile, source))).toBe(late)
    expect(texts(await onServer(compile, source))).toBe(right)
  })

  // Known limit, as in 0.59: without the compiler the function runs where the element is placed.
  it('runs a function in a fragment where the JSX stands on the server', async () => {
    const row = '<li title={() => fmt(n)}>{fmt(n)}</li>'
    for (const source of [
      app(`let n = 1; const el = <>${row}</>; n = 2; return <ul>{el}</ul>`),
      app(`let n = 1; const el = <Pass><>${row}</></Pass>; n = 2; return <ul>{el}</ul>`),
    ]) {
      const page = await onServer(compile, source)
      expect(texts(page)).toBe(texts(onClient(withoutCompiler, source)))
      expect(page.querySelector('li')!.title).toBe('[1]')
    }
  })

  it('reads what a fragment in a component shows when there is something to read', async () => {
    const page = (isKnown: boolean): string =>
      `const App = () => { const user = signal(${isKnown ? "{ name: 'Ada' }" : 'null'}); return <ul><Show when={() => user()}><><li>{user().name}</li><li title={fmt(user().name)}>x</li></></Show></ul> }`
    for (const [isKnown, right] of [[false, ''], [true, 'Ada x']] as const) {
      expect(texts(onClient(compile, page(isKnown)))).toBe(right)
      // Known limit, as in 0.59: the server reads `user().name` before `<Show>` can hide it.
      if (isKnown) expect(texts(await onServer(compile, page(isKnown)))).toBe(right)
      else await expect(onServer(compile, page(isKnown))).rejects.toThrow(TypeError)
    }
  })

  // An element that shows a signal waits, and a list that is changed in place tells nobody.
  it('known limit: a signal of the file whose list is emptied in place, and not set', async () => {
    const page = (change: string): string => app(`const all = signal([1, 2]); const el = <li>{all()}</li>; ${change}; return <ul>{el}</ul>`)
    expect(texts(onClient(withoutCompiler, page('all().splice(0)')))).toBe('12')
    expect(texts(onClient(compile, page('all().splice(0)')))).toBe('')
    expect(texts(await onServer(compile, page('all().splice(0)')))).toBe('12')
    expect(texts(onClient(compile, page('all.set([3])')))).toBe('3')
    expect(texts(await onServer(compile, page('all.set([3])')))).toBe('12')
  })

  it.each(WARNED)('known limit, with a warning: %s', async (_what, source, late) => {
    expect(texts(onClient(withoutCompiler, source))).not.toBe(late)
    expect(texts(onClient(compile, source))).toBe(late)
    expect(texts(await onServer(compile, source))).toBe(late)
  })
})

// As in 0.59: the server renders what is in a component last. The bare compiler without
// `templatizeComponentChildren` does so on the client too.
describe.each(backends.filter(([name]) => !name.includes('h()')))('%s: known limit, only on the server', (_name, compile) => {
  it.each([
    ['an element in a component in the row', '<li><Pass><b>{fmt(n)}</b></Pass></li>'],
    ['a fragment in the row', '<li><>{fmt(n)}</></li>'],
  ])('%s', async (_what, row) => {
    const source = rows(`n++; return ${row}`, 'let n = 0; ')
    expect(texts(onClient(compile, source))).toBe('[1] [2] [3]')
    expect(texts(await onServer(compile, source))).toBe('[3] [3] [3]')
  })
})
