/** Conditions: what follows a test is only made again when its answer is another one. */
import { createSignal, Show, Switch, Match, onMount, onCleanup, createMemo } from 'solid-js'
export const log = []
const [n, setN] = createSignal(6)
const [name, setName] = createSignal('Ann')
const Box = (props) => { log.push('box ' + props.label); onCleanup(() => log.push('box gone ' + props.label)); return <em>{props.label}{props.children}</em> }
export default function App() {
  let id = 1
  const next = () => id++
  log.push('body')
  return <div>
    <p>{n() > 5 ? <Box label={name()} /> : <b>small</b>}</p>
    <p>{n() > 5 && <input value={name()} />}</p>
    <p>{n() ? 'yes' : 'no'}</p>
    <Show when={n() > 5} fallback={<i>none</i>}><Box label="shown">{n()}</Box></Show>
    <Show when={name()}>{(it) => <u>{it()}</u>}</Show>
    <Switch fallback={<s>other</s>}><Match when={n() === 7}><s>seven</s></Match><Match when={n() === 2}><s>two</s></Match></Switch>
    <button onClick={() => log.push('id ' + next())}>go</button>
    <span class={n() > 6 ? 'hi' : 'lo'} classList={{ on: n() > 6, off: n() < 3 }} style={{ color: n() > 6 ? 'red' : 'blue' }}>x</span>
  </div>
}
export const steps = [['6 to 7', () => setN(7)], ['click', (a) => a.querySelector('button').click()], ['name', () => setName('Bob')], ['click', (a) => a.querySelector('button').click()], ['to 2', () => setN(2)], ['to 0', () => setN(0)], ['back', () => setN(9)], ['no name', () => setName('')]]
const why = 'What reads the same value runs again in the order in which it was made, a component that is taken away ends where it stands.'
export const differs = [
  { step: 'back', why, what: 'log', solid: 'box shown, box Bob', layer: 'box Bob, box shown' },
  { step: 'end', why, what: 'log', solid: 'box gone shown, box gone ', layer: 'box gone , box gone shown' },
]
