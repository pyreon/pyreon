/** A list in a store that loses rows in place: every way to show it, and who reads its length or a row that is gone. */
import { createEffect, For, Index, Show } from 'solid-js'
import { createStore, produce } from 'solid-js/store'

export const log = []
const [store, setStore] = createStore({ names: ['a', 'b', 'c', 'd', 'e'], rows: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }] })
const Rows = (props) => <ol><For each={props.each}>{(row) => <li>{row.id}</li>}</For></ol>

export default function App() {
  createEffect(() => log.push('all ' + store.names.join('')))
  createEffect(() => log.push('last ' + store.names[4]))
  createEffect(() => log.push('ids ' + JSON.stringify(store.rows)))

  return <div>
    <For each={store.names} fallback="empty">{(name, at) => <b title={at()}>{name}</b>}</For>
    <Index each={store.names}>{(name) => <i>{name()}</i>}</Index>
    <p>{store.names}</p>
    <p>{store.names.map((name) => <u>{name}</u>)}</p>
    <Show when={store.names.length > 2}>{store.names.length}</Show>
    <Rows each={store.rows} />
  </div>
}

const change = (name, how) => () => setStore(name, produce(how))

export const steps = [
  ['splice', change('names', (names) => { names.splice(1, 1) })],
  ['pop', change('names', (names) => { names.pop() })],
  ['shift', change('names', (names) => { names.shift() })],
  ['length', change('names', (names) => { names.length = 1 })],
  ['push', change('names', (names) => { names.push('f', 'g') })],
  ['splice rows', change('rows', (rows) => { rows.splice(0, 1) })],
  ['swap rows', change('rows', (rows) => { rows.reverse() })],
  ['no rows', change('rows', (rows) => { rows.length = 0 })],
  ['none', () => setStore('names', [])],
]
