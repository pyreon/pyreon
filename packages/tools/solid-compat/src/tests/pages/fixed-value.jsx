/** The value of a `<select>` that never changes. Solid writes it into the markup, where a browser does not look at it. */
import { createSignal } from 'solid-js'

export const log = []
const [n, setN] = createSignal(0)

export default function App() {
  return <p>{n()}<select value="Bo"><option>Ada</option><option>Bo</option></select></p>
}

export const steps = [['another number', () => setN(1)]]

const why = 'The layer shows the option that the value names, Solid the first one.'

export const differs = [
  { step: 'start', why, what: 'dom', solid: '<p 1>0<select 2 now="Ada"><option 3>Ada</><option 4>Bo</></></>', layer: '<p 1>0<select 2 now="Bo"><option 3>Ada</><option 4>Bo</></></>' },
  { step: 'another number', why, what: 'dom', solid: '<p 1>1<select 2 now="Ada"><option 3>Ada</><option 4>Bo</></></>', layer: '<p 1>1<select 2 now="Bo"><option 3>Ada</><option 4>Bo</></></>' },
]
