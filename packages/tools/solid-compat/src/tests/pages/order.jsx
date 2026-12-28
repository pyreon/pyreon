/** The order of effects, computations and cleanups. */
import { createSignal, createMemo, createEffect, createRenderEffect, createComputed, onMount, onCleanup, Show, For } from 'solid-js'
export const log = []
const [n, setN] = createSignal(1), [on, setOn] = createSignal(true), [rows, setRows] = createSignal(['a', 'b'])
const Kid = (p) => { onCleanup(() => log.push('cleanup ' + p.id)); onMount(() => log.push('mount ' + p.id)); createEffect(() => { log.push('effect ' + p.id + n()); onCleanup(() => log.push('end ' + p.id)) }); return <i>{p.id}</i> }
export default function App() {
  let box
  createEffect(() => { log.push('effect sees ' + (box ? box.tagName + ' connected ' + box.isConnected : 'no element') + ' ' + n()) })
  createRenderEffect(() => { log.push('render effect sees ' + (box ? box.tagName : 'no element') + ' ' + n()) })
  createComputed(() => { log.push('computed ' + n()) })
  onMount(() => log.push('app mount sees ' + (box ? box.tagName : 'no element')))
  const [text, setText] = createSignal('')
  createEffect(() => { setText('n is ' + n()); log.push('text says ' + document.querySelector('p')?.textContent) })
  onCleanup(() => log.push('app cleanup'))
  return <div ref={box}><p>{text()}</p><Show when={on()}><Kid id="x" /><Kid id="y" /></Show><For each={rows()}>{(r) => <Kid id={r} />}</For></div>
}
export const steps = [['n', () => setN(2)], ['twice', () => { setN(3); setN(4) }], ['hide', () => setOn(false)], ['rows', () => setRows(['b', 'c'])], ['show', () => setOn(true)]]
export const differs = [
  {
    step: 'n',
    why: 'Computations run again before render effects in Solid, here all of them in the order in which they were made.',
    what: 'log',
    solid: 'computed 2, render effect sees DIV 2, effect sees DIV connected true 2, text says n is 1, end x, effect x2, end y, effect y2, end a, effect a2, end b, effect b2',
    layer: 'render effect sees DIV 2, computed 2, effect sees DIV connected true 2, text says n is 1, end x, effect x2, end y, effect y2, end a, effect a2, end b, effect b2',
  },
  {
    step: 'twice',
    why: 'Solid takes a reader out of the list of a signal by putting the last one in its place, so its order changes with every update. Here it stays.',
    what: 'log',
    solid: 'computed 3, render effect sees DIV 3, end a, effect a3, effect sees DIV connected true 3, text says n is 2, end x, effect x3, end y, effect y3, end b, effect b3, computed 4, render effect sees DIV 4, end y, effect y4, end a, effect a4, effect sees DIV connected true 4, text says n is 3, end x, effect x4, end b, effect b4',
    layer: 'render effect sees DIV 3, computed 3, effect sees DIV connected true 3, text says n is 2, end x, effect x3, end y, effect y3, end a, effect a3, end b, effect b3, render effect sees DIV 4, computed 4, effect sees DIV connected true 4, text says n is 3, end x, effect x4, end y, effect y4, end a, effect a4, end b, effect b4',
  },
  {
    step: 'hide',
    why: 'Of two components side by side the last one ends first in Solid, here the first one.',
    what: 'log',
    solid: 'end y, end x, cleanup y, cleanup x',
    layer: 'end x, cleanup x, end y, cleanup y',
  },
  {
    step: 'end',
    why: 'As in the step before.',
    what: 'log',
    solid: 'end y, end x, cleanup y, cleanup x, end b, cleanup b, end c, cleanup c, app cleanup',
    layer: 'end x, cleanup x, end y, cleanup y, end b, cleanup b, end c, cleanup c, app cleanup',
  },
]
