/** Lists beside values that are known already when they are read: the place of a row, what a `<Show>` hands on, a selector, a condition. */
import { createSelector, createSignal, For, Index, mapArray, Show } from 'solid-js'

export const log = []
const [rows, setRows] = createSignal(['a', 'b', 'c'])
const [user, setUser] = createSignal({ name: 'Ann', isAdmin: false })
const [chosen, setChosen] = createSignal('a')
const isChosen = createSelector(chosen)

function Named(props) {
  return <p>{props.name.length > 2 && props.name ? <em title={props.name}>{[<b>{props.name}</b>, props.name]}</em> : null}</p>
}

function Placed(props) {
  const name = <b>{props.of}</b>

  return <li>{[name, props.at]}{isChosen(props.of) ? [<i>!</i>, props.at] : props.at}</li>
}

export default function App() {
  const placed = mapArray(rows, (row, at) => { const name = <u>{row}</u>; return <s>{[name, at()]}</s> })

  return <div>
    <Show when={user()}>{(it) => <section><Named name={it().name} /><Named name={it().name} />{[<i>{it().name}</i>, it().isAdmin ? 'admin' : 'guest']}</section>}</Show>
    <ul><For each={rows()}>{(row, at) => <Placed of={row} at={at()} />}</For></ul>
    <ol><Index each={rows()}>{(row, at) => { const place = <b>{at}</b>; return <li>{[place, row()]}</li> }}</Index></ol>
    {placed()}
  </div>
}

export const steps = [
  ['another order', () => setRows(['c', 'a', 'b'])],
  ['another name', () => setUser({ name: 'Ben', isAdmin: false })],
  ['another one is chosen', () => setChosen('b')],
  ['an admin', () => setUser({ name: 'Ben', isAdmin: true })],
  ['a short name', () => setUser({ name: 'Al', isAdmin: true })],
  ['one goes', () => setRows(['b', 'a'])],
  ['a long name', () => setUser({ name: 'Christine', isAdmin: true })],
  ['nobody', () => setUser(undefined)],
  ['somebody', () => setUser({ name: 'Dan', isAdmin: false })],
]
