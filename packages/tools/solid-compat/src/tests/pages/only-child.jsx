/** One expression between the tags of a component that shows its content: the page follows what it reads. */
import { createContext, createEffect, createSignal, ErrorBoundary, onCleanup, Show, Suspense, useContext } from 'solid-js'
import { Dynamic } from 'solid-js/web'

export const log = []
const [n, setN] = createSignal(1)
const [open, setOpen] = createSignal(true)
const Ctx = createContext('no context')

const Kid = (props) => {
  log.push('body ' + props.of)
  createEffect(() => log.push(props.of + ' sees ' + n()))
  onCleanup(() => log.push('gone ' + props.of))

  return <b>{props.of} {useContext(Ctx)}<input name={props.of} /></b>
}

const Around = (props) => <Ctx.Provider value="around">{props.children}</Ctx.Provider>
const Box = (props) => <em>{props.children}</em>

const Once = (props) => {
  const { children } = props

  return <div>{children}</div>
}

export default function App() {
  return <main>
    <p><Ctx.Provider value="a value">{open() && <Kid of="provider" />}</Ctx.Provider></p>
    <p><Ctx.Provider value="a value">{open() ? <Kid of="yes" /> : <Kid of="no" />}</Ctx.Provider></p>
    <p><Ctx.Provider value="a value">{n()}</Ctx.Provider></p>
    <p><Around>{open() && <Kid of="around" />}</Around></p>
    <p><Around><Around>{n()}</Around></Around></p>
    <p><ErrorBoundary fallback="failed">{open() && <Kid of="boundary" />}</ErrorBoundary></p>
    <p><ErrorBoundary fallback="failed">{n()}</ErrorBoundary></p>
    <p><Suspense fallback="waits">{open() && <Kid of="suspense" />}</Suspense></p>
    <p><Suspense fallback="waits">{n()}</Suspense></p>
    <p><Dynamic component={Box}>{open() && <Kid of="dynamic" />}</Dynamic></p>
    <p><Dynamic component="u">{n()}</Dynamic></p>
    <p><Show when={true}>{open() && <Kid of="show" />}</Show></p>
    <Box>{open() && <Kid of="box" />}</Box>
    <Once>{n()}</Once>
  </main>
}

export const steps = [
  ['two', () => setN(2)],
  ['closed', () => setOpen(false)],
  ['three', () => setN(3)],
  ['open', () => setOpen(true)],
]

const ORDER = 'Parts side by side run and end in the order in which they stand, in Solid sometimes the last one first.'

export const differs = [
  {
    step: 'closed',
    why: ORDER,
    what: 'log',
    solid: 'gone provider, gone yes, body no, gone around, gone boundary, gone suspense, gone show, gone dynamic, gone box, no sees 2',
    layer: 'gone provider, gone yes, body no, gone around, gone boundary, gone suspense, gone dynamic, gone show, gone box, no sees 2',
  },
  {
    step: 'open',
    why: ORDER,
    what: 'log',
    solid: 'body show, body provider, gone no, body yes, body around, body boundary, body suspense, body dynamic, body box, show sees 3, provider sees 3, yes sees 3, around sees 3, boundary sees 3, suspense sees 3, dynamic sees 3, box sees 3',
    layer: 'body provider, gone no, body yes, body around, body boundary, body suspense, body dynamic, body show, body box, provider sees 3, yes sees 3, around sees 3, boundary sees 3, suspense sees 3, dynamic sees 3, show sees 3, box sees 3',
  },
  {
    step: 'end',
    why: ORDER,
    what: 'log',
    solid: 'gone box, gone show, gone dynamic, gone suspense, gone boundary, gone around, gone yes, gone provider',
    layer: 'gone provider, gone yes, gone around, gone boundary, gone suspense, gone dynamic, gone show, gone box',
  },
]
