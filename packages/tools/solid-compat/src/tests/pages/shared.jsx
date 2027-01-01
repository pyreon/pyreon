/** State that two components share. */
import { createSignal, createMemo, createEffect, onMount, onCleanup } from 'solid-js'
import { createStore } from 'solid-js/store'

export const log = []
const [count, setCount] = createSignal(1)
const [state, setState] = createStore({ count: 1, rows: [{ id: 1, name: 'a' }, { id: 2, name: 'b' }] })
const Child = (props) => { log.push('child body'); onMount(() => log.push('child mounted')); onCleanup(() => log.push('child gone')); return <i>{props.value}</i> }

export default function App() {
  log.push('body')
  const double = createMemo(() => count() * 2)
  const [own, setOwn] = createSignal(0)
  App.setOwn = setOwn
  createEffect(() => { log.push('effect ' + count()) })

  return <div><b title={count()}>{count()}</b><u>{state.count}</u><s>{double()}</s><p>{own()}</p><input /><Child value={count() + own()} /><q>{state.rows.length}</q></div>
}

export const steps = [['shared signal', () => setCount(count() + 1)], ['store', () => setState('count', (c) => c + 1)], ['own signal', () => App.setOwn(5)], ['rows', () => setState('rows', (r) => [...r, { id: 3, name: 'c' }])]]
