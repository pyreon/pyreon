/** `<Suspense>` with its props in a spread, as in a part of the app that hands them on. */
import { createResource, createSignal, Suspense } from 'solid-js'

export const log = []
const [n, setN] = createSignal(1)
const [isLate, setLate] = createSignal(false)
const wait = { fallback: 'wait' }

const Wait = (props) => <Suspense {...props} />
const Value = (props) => <b>{isLate() ? props.value : 'not asked'}</b>
const Handed = (props) => <Value {...props} />

export default function App() {
  const [data] = createResource(n, (at) => new Promise((resolve) => { setTimeout(resolve, 8, 'data ' + at) }))

  return <div>
    <section><Wait fallback={<i>wait {n()}</i>}><b>{data()}</b></Wait></section>
    <section><Suspense {...wait}><b>{data()}</b></Suspense></section>
    <section><Suspense {...{ get fallback() { return <i>{n()}</i> } }}><b>{data()}</b><u>{n()}</u></Suspense></section>
    <section><Suspense fallback="by name" {...(n() > 1 && { fallback: 'late' })}><b>{data()}</b></Suspense></section>
    <section><Suspense fallback="waits for nobody"><Handed value={data()} /></Suspense></section>
  </div>
}

/** Each step gets some time, and the answer needs more than that of one. */
const nothing = () => {}

export const steps = [
  ['answered', nothing],
  ['asked', () => setLate(true)],
  ['two', () => setN(2)],
  ['answered again', nothing],
]
