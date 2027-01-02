/** The same children in each row of a list: every row has elements, conditions and memos of its own, and keeps them when another row goes. */
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js'

export const log = []
const [rows, setRows] = createSignal(['a', 'b', 'c'])
const [n, setN] = createSignal(1)
const [name, setName] = createSignal('x')
const Rows = (props) => <ul><For each={rows()}>{(row) => <li>{row}{props.children}</li>}</For></ul>
const Lists = (props) => <ol><For each={rows()}>{(row) => <li>{[<b>{row}</b>, props.children, n()]}</li>}</For></ol>
const Leaf = (props) => { const twice = createMemo(() => props.of * 2); createEffect(() => log.push('leaf ' + twice())); onCleanup(() => log.push('leaf gone')); return <i>{twice()}</i> }

export default function App() {
  return <div>
    <Rows>{n() > 1 ? <b>many</b> : <i>one</i>}{name()}</Rows>
    <Rows><section>{[<em title={name()}>{n() > 1 ? <b>{n()}</b> : 'one'}</em>, name()]}</section></Rows>
    <Lists>{n() > 2 ? <u>{name()}</u> : <s>{n()}</s>}</Lists>
    <Rows><Show when={n() > 1} fallback={<q>few</q>}>{[<Leaf of={n()} />, name()]}</Show></Rows>
  </div>
}

export const steps = [
  ['the first goes', () => setRows(['b', 'c'])],
  ['two', () => setN(2)],
  ['name', () => setName('y')],
  ['a new one', () => setRows(['c', 'b', 'd'])],
  ['three', () => setN(3)],
  ['the middle goes', () => setRows(['c', 'd'])],
  ['name again', () => setName('z')],
  ['one', () => setN(1)],
]
