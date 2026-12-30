/** What a `<Suspense>` shows while something in it is asked for again, moves, or is not read any more. */
import { createEffect, createMemo, createRenderEffect, createResource, createSignal, lazy, onCleanup, onMount, Show, startTransition, Suspense, useTransition } from 'solid-js'

export const log = []
/** The steps say when an answer is there. */
const open = []
/** On a server nobody makes a step: there, and until the first step after it, the answers come by themselves. */
let isSent = false
export const sent = () => { isSent = true }
const ask = (what) => new Promise((resolve, reject) => { log.push('asks ' + what); open.push({ yes: () => resolve('answer ' + what), no: () => reject(new Error('no ' + what)) }); if (isSent) setTimeout(resolve, 5, 'answer ' + what) })
const answer = (kind = 'yes') => async () => { for (const it of open.splice(0)) it[kind](); await new Promise((resolve) => setTimeout(resolve)) }
const [id, setId] = createSignal(1)
const [reads, setReads] = createSignal(true)
const [part, setPart] = createSignal('memo')
const [on, setOn] = createSignal(true)
const [first, setFirst] = createSignal(false)
let refetch, start

const Kid = (props) => {
  let box
  onMount(() => log.push('mount ' + props.name + ' ' + box?.isConnected))
  createEffect(() => log.push('effect ' + props.name + ' ' + String(props.value)))
  onCleanup(() => log.push('gone ' + props.name))

  return <b ref={box}>{props.name} {props.value}</b>
}

const Later = lazy(() => ask('chunk').then(() => ({ default: (props) => <Kid name="lazy" value={props.of} /> })))

const Main = () => {
  const [data, actions] = createResource(id, (it) => ask(it))
  const [isPending, startOwn] = useTransition()
  refetch = actions.refetch
  start = startOwn
  const name = createMemo(() => (reads() ? data() : 'not read'))
  createRenderEffect(() => log.push('state ' + data.state))

  return <section>
    <Kid name="main" value={data()} />
    <i title={data.latest}>{String(isPending())}</i>
    <Suspense fallback="inner waits"><Show when={part() === 'memo'} fallback={<Later of={id()} />}><p>{name()}</p></Show></Suspense>
  </section>
}

const OnlyMemo = () => {
  const [data] = createResource(() => ask('memo'))
  const name = createMemo(() => (reads() ? data() : 'not read'))
  return <u>{name()}</u>
}

const First = () => { const [data] = createResource(first, () => ask('first')); return <s>{data()}</s> }

/** The memo belongs to the component around the boundary, and what shows it stands inside. */
const Around = () => {
  const [data] = createResource(() => ask('around'))
  const name = createMemo(() => data())
  return <Suspense fallback="inner waits"><q>{name()}</q></Suspense>
}

export default function App() {
  return <main>
    <Suspense fallback="waits"><Show when={on()} fallback="off"><Main /></Show></Suspense>
    <Suspense fallback="memo waits"><OnlyMemo /></Suspense>
    <Suspense fallback="first waits"><First /></Suspense>
    <Suspense fallback="around waits"><Around /></Suspense>
  </main>
}

export const steps = [
  ['not read any more', () => { isSent = false; setReads(false) }],
  ['answers', answer()],
  ['read', () => setReads(true)],
  ['another id', () => setId(2)],
  ['answers 2', answer()],
  ['asks again', () => { refetch() }],
  ['answers 3', answer()],
  ['in a transition', () => { startTransition(() => { setId(3) }) }],
  ['answers 4', answer()],
  ['in an own transition', () => { start(() => { setId(4) }) }],
  ['answers 5', answer()],
  ['a first request in a transition', () => { startTransition(() => { setFirst(true) }) }],
  ['answers 6', answer()],
  ['lazy', () => setPart('lazy')],
  ['answers 7', answer()],
  ['off while it waits', () => { setId(5); setOn(false) }],
  ['answers 8', answer()],
  ['on', () => setOn(true)],
  ['answers 9', answer()],
]

const FORK = 'In a transition Solid keeps the old state of a resource next to the new one. Here there is one state, which says `refreshing`; the page stays as it is, too.'
const OUTER = 'Effects in an inner `<Suspense>` run in Solid while an outer one still shows its fallback, with elements that are not in the page. Here they wait for the outer one.'
const ORDER = 'Components side by side and in each other are taken away in the order in which they were made.'

export const differs = [
  {
    step: 'in a transition',
    why: FORK,
    what: 'log',
    solid: 'asks 3',
    layer: 'asks 3, state refreshing',
  },
  {
    step: 'in an own transition',
    why: FORK,
    what: 'log',
    solid: 'asks 4',
    layer: 'asks 4, state refreshing',
  },
  {
    step: 'off while it waits',
    why: `${OUTER} ${ORDER}`,
    what: 'log',
    solid: 'asks 5, state refreshing, effect lazy 5, gone lazy, gone main',
    layer: 'asks 5, state refreshing, gone main, gone lazy',
  },
  {
    step: 'on',
    why: OUTER,
    what: 'log',
    solid: 'asks 5, state pending, mount lazy false, effect lazy 5',
    layer: 'asks 5, state pending',
  },
  {
    step: 'answers 9',
    why: OUTER,
    what: 'log',
    solid: 'state ready, mount main true, effect main answer 5',
    layer: 'state ready, mount main true, effect main answer 5, mount lazy true, effect lazy 5',
  },
  {
    step: 'end',
    why: ORDER,
    what: 'log',
    solid: 'gone lazy, gone main',
    layer: 'gone main, gone lazy',
  },
]
