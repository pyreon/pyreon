/** A `ref` that writes a signal, and code that sets off more of itself: all of it comes to rest. */
import { createEffect, createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'

export const log = []
const [n, setN] = createSignal(0)
const [on, setOn] = createSignal(true)
const [chain, setChain] = createSignal(0)
const nameOf = (node) => node?.tagName ?? 'none'

const Own = (props) => {
  const [node, setNode] = createSignal()
  createEffect(() => log.push('own ' + props.of + ' ' + nameOf(node())))
  return <p ref={setNode}>{node() ? 'has it' : 'none'} {n()} {props.of}</p>
}

const Handed = (props) => <b ref={props.ref}>{props.children}</b>

const Row = (props) => {
  const [seen, setSeen] = createSignal(0)
  createEffect(() => { if (props.last() > props.at) { setSeen((it) => it + 1); props.next() } })
  return <i>{seen()}</i>
}

const Rows = () => {
  const rows = Array.from({ length: 30 }, () => createSignal(0))
  return <For each={rows}>{([last], at) => <Row at={0} last={() => (at() === 0 ? chain() : last())} next={() => rows[at() + 1]?.[1]((it) => it + 1)} />}</For>
}

export default function App() {
  const [a, setA] = createSignal(), [b, setB] = createSignal(), [c, setC] = createSignal(), [d, setD] = createSignal()
  const [width, setWidth] = createSignal(0), [rounds, setRounds] = createSignal(0)
  const both = createMemo(() => (a() && b() ? 'both' : 'not both'))
  let plain
  onMount(() => { setWidth(plain.children.length); log.push('mount ' + nameOf(plain)) })
  createEffect(() => { if (rounds() < n() * 5) setRounds(rounds() + 1) })

  return <div ref={plain}>
    <p ref={(it) => setA(it)}>{a() ? 'has it' : 'none'} {n()}</p>
    {a() && <q ref={setB}>{both()}</q>}
    <Dynamic component="u" ref={setC}>{nameOf(c())}</Dynamic>
    <Handed ref={setD}>{nameOf(d())}</Handed>
    <Own of="first" />
    <Show when={on()}><s ref={(it) => log.push('ref ' + nameOf(it) + ' in the page: ' + it.isConnected)}>{width()} {rounds()}</s><Own of="shown" /></Show>
    <Rows />
  </div>
}

export const steps = [
  ['n', () => setN(1)],
  ['off', () => setOn(false)],
  ['on', () => setOn(true)],
  ['chain', () => setChain(1)],
  ['chain again', () => setChain(2)],
]

export const differs = [
  {
    step: 'on',
    why: 'Solid calls a `ref` before the element is in the page, here content that comes with an update is in it already.',
    what: 'log',
    solid: 'ref S in the page: false, own shown P',
    layer: 'ref S in the page: true, own shown P',
  },
]

/** The `ref` of the first element has written `a` by then, so there is more on the page than the server has sent. */
export const says = ['[Pyreon] Hydration mismatch (tag): expected q, got  at root > div > reactive']
