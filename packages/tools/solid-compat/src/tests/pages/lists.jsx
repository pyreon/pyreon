/** Lists over a store. */
import { createSignal, For, Index, onCleanup, createSelector } from 'solid-js'
import { createStore, produce, reconcile } from 'solid-js/store'
export const log = []
const [state, set] = createStore({ rows: [{ id: 1, name: 'a', tags: ['x'] }, { id: 2, name: 'b', tags: [] }], picked: null, user: { name: 'Ann', address: { city: 'Brno' } } })
const Row = (props) => { log.push('row ' + props.row.id); onCleanup(() => log.push('row gone')); return <li class={state.picked === props.row ? 'on' : ''}>{props.row.name} {props.at} <For each={props.row.tags}>{(t) => <b>{t}</b>}</For></li> }
const User = (props) => <p>{props.user.name} {props.user.address.city} {props.rest?.length}</p>
export default function App() {
  log.push('body')
  return <div>
    <ul><For each={state.rows} fallback={<li>none</li>}>{(row, i) => <Row row={row} at={i()} />}</For></ul>
    <ol><Index each={state.rows}>{(row, i) => <li>{i}:{row().name}</li>}</Index></ol>
    <p>{state.rows.length} {state.rows.map((r) => r.name).join()} {state.rows.indexOf(state.picked)}</p>
    <User user={state.user} rest={state.rows} />
    <i>{state.picked?.name}</i>
  </div>
}
export const steps = [
  ['pick', () => set('picked', state.rows[1])],
  ['same row', () => log.push(String(state.picked === state.rows[1]))],
  ['rename', () => set('rows', 1, 'name', 'z')],
  ['still same', () => log.push(String(state.picked === state.rows[1]))],
  ['tag', () => set('rows', 0, 'tags', (t) => [...t, 'y'])],
  ['push', () => set(produce((s) => { s.rows.push({ id: 3, name: 'c', tags: [] }) }))],
  ['swap', () => set('rows', (r) => [r[2], r[1], r[0]])],
  ['filter', () => set('rows', (r) => r.filter((x) => x.id !== 1))],
  ['replace', () => set('rows', [{ id: 9, name: 'n', tags: ['q'] }])],
  ['reconcile', () => set('rows', reconcile([{ id: 9, name: 'm', tags: ['q', 'w'] }, { id: 4, name: 'o', tags: [] }]))],
  ['user', () => set('user', { name: 'Bob' })],
  ['city', () => set('user', 'address', 'city', 'Praha')],
  ['user new', () => set('user', { name: 'Eve', address: { city: 'Plzen' } })],
  ['empty', () => set('rows', [])],
]
