/** A field whose value belongs to something that comes beside it: the options of a select, the limits of a range. */
import { createSignal, For, onMount, Show } from 'solid-js'

export const log = []
const [names, setNames] = createSignal(['Ada', 'Bo', 'Cy'])
const [chosen, setChosen] = createSignal('Bo')
const [late, setLate] = createSignal([])
const [max, setMax] = createSignal(200)
const [level, setLevel] = createSignal(150)

export default function App() {
  onMount(() => log.push('mounted'))

  return <div>
    <input name="typed" />
    <select name="list" value={chosen()} onChange={(event) => setChosen(event.currentTarget.value)}>
      <For each={names()}>{(name) => <option value={name}>{name}</option>}</For>
    </select>
    <select name="late" value={chosen()}>
      <For each={late()}>{(name) => <option>{name}</option>}</For>
    </select>
    <Show when={max() > 200}><select name="shown" value={chosen()}><option>Ada</option><option>Bo</option></select></Show>
    <input name="range" type="range" value={level()} min={100} max={max()} />
    <input name="number" type="number" max={max()} value={level()} />
  </div>
}

const read = (page) => {
  for (const field of page.querySelectorAll('select, input')) log.push(`${field.name} ${field.value}`)
}

export const steps = [
  ['read', read],
  ['another choice', () => setChosen('Cy')],
  ['read it', read],
  ['the options come', () => setLate(['Ada', 'Bo', 'Cy'])],
  ['read them', read],
  ['fewer options', () => setNames(['Ada', 'Bo'])],
  ['read the rest', read],
  ['chosen from them', () => setChosen('Bo')],
  ['read that', read],
  ['a user picks', (page) => { const it = page.querySelector('[name=list]'); it.value = 'Ada'; it.dispatchEvent(new Event('change', { bubbles: true })) }],
  ['read the pick', read],
  ['a higher limit', () => { setMax(300); setLevel(280) }],
  ['read the level', read],
]
