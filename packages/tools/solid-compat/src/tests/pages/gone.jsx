/** A component that goes while its first effects wait, or in the update that made it. */
import { batch, createEffect, createMemo, createRenderEffect, createSignal, onCleanup, onMount, Show } from 'solid-js'

export const log = []
const [on, setOn] = createSignal(true)
const [also, setAlso] = createSignal(false)

const Late = (props) => {
  onMount(() => log.push('mount ' + props.name))
  createEffect(() => log.push('effect ' + props.name + ' ' + String(also())))
  onCleanup(() => log.push('cleanup ' + props.name))

  return <i>{props.name}</i>
}

export default function App() {
  createEffect(() => { if (on()) { log.push('takes away'); setOn(false) } })
  createRenderEffect(() => { if (also()) { log.push('takes away at once'); setAlso(false) } })
  const both = createMemo(() => on() && also())

  return <p><Show when={on()} fallback="none"><Late name="one" /></Show><Show when={also()} fallback="none"><Late name="two" /></Show>{String(both())}</p>
}

export const steps = [
  ['on', () => setOn(true)],
  ['also', () => setAlso(true)],
  ['on and off', () => batch(() => { setOn(true); setOn(false) })],
  ['both', () => batch(() => { setOn(true); setAlso(true) })],
]

const NEVER = 'What an update takes away again may not be made at all.'

export const differs = [
  {
    step: 'also',
    why: NEVER,
    what: 'log',
    solid: 'takes away at once, cleanup two',
    layer: 'takes away at once',
  },
  {
    step: 'both',
    why: NEVER,
    what: 'log',
    solid: 'takes away at once, takes away, cleanup one, cleanup two',
    layer: 'takes away at once, takes away, cleanup one',
  },
]
