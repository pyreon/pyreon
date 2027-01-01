/** When a component keeps its state, and when it starts from the beginning. */
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'

export const log = []
const [n, setN] = createSignal(0)
const [tab, setTab] = createSignal('a')

const counted = (name, start) => (props) => {
  const [count, setCount] = createSignal(start)
  log.push('body ' + name)
  onMount(() => { log.push('mount ' + name) })
  onCleanup(() => log.push('gone ' + name))
  createEffect(() => log.push(name + ' sees ' + props.of))

  return <button name={name} onClick={() => setCount(count() + 1)}>{name} {count()} {props.of}</button>
}

const A = counted('a', 10), B = counted('b', 20), C = counted('c', 30)
const withFrame = (Inner) => (props) => <fieldset><Inner {...props} /></fieldset>
const Panel = (props) => { onCleanup(() => log.push('panel gone ' + props.of)); return <section>{props.children}</section> }

export default function App() {
  const Inside = (props) => { const [text, setText] = createSignal('mine'); return <input value={text()} onInput={(event) => setText(event.target.value)} title={props.of} /> }
  const Framed = withFrame(C)
  const [steps, setSteps] = createSignal(0)
  const Child = () => { onMount(() => setSteps((it) => it + 1)); onCleanup(() => setSteps((it) => it + 100)); return <u>child</u> }
  const chosen = createMemo(() => (tab() === 'a' ? A : B))

  return <div>
    <p>{tab() === 'a' ? <A of={n()} /> : <B of={n()} />}</p>
    <p>{n() % 2 ? <Inside of="odd" /> : <Inside of="even" />}</p>
    <p><Inside of={n()} /></p>
    <Framed of={n()} />
    <Dynamic component={chosen()} of="dynamic" />
    <Show when={n() < 3}><Panel of={n()}><Child /></Panel></Show>
    <For each={['a', 'b', 'c']}>{(name) => <Show when={tab() === name}><Panel of={name}>{name}</Panel></Show>}</For>
    <output>{steps()}</output>
  </div>
}

const press = (name) => (page) => page.querySelectorAll(`button[name="${name}"]`).forEach((it) => it.click())
const type = (page) => { for (const it of page.querySelectorAll('input[title]')) { it.value = 'typed'; it.dispatchEvent(new Event('input', { bubbles: true })) } }

export const steps = [
  ['count', press('a')],
  ['count c', press('c')],
  ['type', type],
  ['another prop', () => setN(1)],
  ['another component', () => setTab('b')],
  ['count b', press('b')],
  ['back', () => setTab('a')],
  ['tab that is not there', () => setTab('c')],
  ['hidden', () => setN(3)],
  ['shown', () => setN(2)],
]

const ORDER = 'Parts side by side run and end in the order in which they stand, in Solid sometimes the last one first.'

export const differs = [
  {
    step: 'another component',
    why: ORDER,
    what: 'log',
    solid: 'gone a, body b, panel gone a, gone a, body b, mount b, b sees dynamic, mount b, b sees 1',
    layer: 'gone a, body b, gone a, body b, panel gone a, mount b, b sees dynamic, mount b, b sees 1',
  },
  {
    step: 'back',
    why: ORDER,
    what: 'log',
    solid: 'panel gone b, gone b, body a, gone b, body a, mount a, a sees dynamic, mount a, a sees 1',
    layer: 'gone b, body a, gone b, body a, panel gone b, mount a, a sees dynamic, mount a, a sees 1',
  },
  {
    step: 'tab that is not there',
    why: ORDER,
    what: 'log',
    solid: 'panel gone a, gone a, body b, gone a, body b, mount b, b sees dynamic, mount b, b sees 1',
    layer: 'gone a, body b, gone a, body b, panel gone a, mount b, b sees dynamic, mount b, b sees 1',
  },
  {
    step: 'end',
    why: ORDER,
    what: 'log',
    solid: 'panel gone 2, gone b, gone b, panel gone c, gone c',
    layer: 'gone b, gone c, gone b, panel gone 2, panel gone c',
  },
]
