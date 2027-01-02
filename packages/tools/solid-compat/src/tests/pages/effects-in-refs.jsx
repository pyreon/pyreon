/** What a `ref` or a directive makes lasts as long as its element. */
import { createEffect, createMemo, createRenderEffect, createSignal, For, onCleanup, onMount, Show } from 'solid-js'

export const log = []
/** In which order they run is in `order.jsx`. */
const lines = []
const note = (what) => lines.push(what)
const [n, setN] = createSignal(1)
const [shown, setShown] = createSignal(true)

const follow = (what) => () => {
  createEffect(() => note(what + ' ' + n()))
  onCleanup(() => note(what + ' ended'))
}

// `use:mark` below: a linter does not see that.
// oxlint-disable-next-line no-unused-vars
const mark = (el, value) => createEffect(() => note('mark ' + value()))

const all = () => {
  const memo = createMemo(() => { note('memo ' + n()); return n() })
  createRenderEffect(() => note('render effect ' + n()))
  onMount(() => note('mounted ' + memo()))
}

const Part = (props) => <p {...props} />

export default function App() {
  return <div>
    <Show when={shown()}><p ref={follow('show')} title={n()} /></Show>
    {shown() && <p ref={follow('condition')} />}
    <Show when={shown()}><Part ref={follow('spread')} title={n()} /></Show>
    <Show when={shown()}><p use:mark={n()} /></Show>
    <Show when={shown()}><p ref={all} /></Show>
    <For each={shown() ? ['a', 'b'] : ['b']}>{(it) => <p ref={follow('row ' + it)} />}</For>
    <p ref={follow('always')} />
  </div>
}

const sorted = () => log.push(lines.splice(0).sort().join())

export const steps = [
  ['ran', sorted],
  ['two', () => setN(2)],
  ['ran for two', sorted],
  ['gone', () => setShown(false)],
  ['ended', sorted],
  ['three', () => setN(3)],
  ['ran for three', sorted],
  ['back', () => setShown(true)],
  ['ran again', sorted],
  ['four', () => setN(4)],
  ['ran for four', sorted],
]
