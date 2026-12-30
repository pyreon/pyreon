/** What `<For>`, `<Index>`, `<Show>` and `<Switch>` give to their functions, and which rows stay. */
import { createEffect, createSignal, For, Index, Match, onCleanup, Show, Switch } from 'solid-js'

export const log = []
const [items, setItems] = createSignal(['a', 'b', 'a'])
const [user, setUser] = createSignal({ name: 'Ann', age: 1 })
const [open, setOpen] = createSignal(1)
const typed = (name) => <input name={name} />

export default function App() {
  return <div>
    <ul><For each={items()} fallback={<li>none</li>}>{(item, at) => { log.push('row ' + item); onCleanup(() => log.push('row gone ' + item)); return <li>{at()} {item} {typed(item)}</li> }}</For></ul>
    <ol><Index each={items()} fallback="nothing">{(item, at) => { log.push('place ' + at); createEffect(() => log.push('place ' + at + ' has ' + item())); return <li>{at} {item()}</li> }}</Index></ol>
    <p><For each={items()}>{(item) => item + ' '}</For></p>
    <p><For each={undefined} fallback="no list">{() => 'never'}</For><For each={null}>{() => 'never'}</For><For each={false}>{() => 'never'}</For></p>
    <Show when={user()} fallback="nobody">{(it) => { log.push('user'); createEffect(() => log.push('age ' + it().age)); onCleanup(() => log.push('user gone')); return <b>{it().name}{typed('user')}</b> }}</Show>
    <Show when={user()} keyed>{(it) => { log.push('keyed ' + it.name); return <b>{it.name}{typed('keyed')}</b> }}</Show>
    <Show when={user()?.name} keyed><b>{typed('keyed name')}</b></Show>
    <Show when={open()}>{() => { log.push('without a parameter'); return <i>open {open()}</i> }}</Show>
    <Show when={open()}><i>{open()}</i> and <i>{typed('open')}</i></Show>
    <Show when={open() > 1}>{'text '}{open()}</Show>
    <Switch fallback={<s>other</s>}>
      <Match when={open() === 0}>zero</Match>
      <Match when={open() > 1 && user()}>{(it) => <s>{it().name} {typed('match')}</s>}</Match>
      <Match when={open() > 1 && 'text'} keyed>{(it) => <s>{it}</s>}</Match>
      <For each={['x']}>{(it) => it}</For>
    </Switch>
  </div>
}

export const steps = [
  ['turned', () => setItems(['b', 'a', 'a'])],
  ['less', () => setItems(['b'])],
  ['more', () => setItems(['c', 'b', 'd'])],
  ['same list', () => setItems((it) => it)],
  ['equal list', () => setItems((it) => [...it])],
  ['none', () => setItems([])],
  ['some', () => setItems(['e'])],
  ['older', () => setUser({ name: 'Ann', age: 2 })],
  ['open 2', () => setOpen(2)],
  ['another', () => setUser({ name: 'Bob', age: 3 })],
  ['nobody', () => setUser(null)],
  ['open 3', () => setOpen(3)],
  ['closed', () => setOpen(0)],
]

const ORDER = 'Parts side by side run and end in the order in which they stand, in Solid sometimes the last one first.'

export const differs = [
  {
    step: 'more',
    why: ORDER,
    what: 'log',
    solid: 'row c, row d, place 1, place 2, place 0 has c, place 1 has b, place 2 has d',
    layer: 'row c, row d, place 1, place 2, place 1 has b, place 2 has d, place 0 has c',
  },
  {
    step: 'none',
    why: ORDER,
    what: 'log',
    solid: 'row gone c, row gone b, row gone d',
    layer: 'row gone b, row gone c, row gone d',
  },
  {
    step: 'some',
    why: ORDER,
    what: 'log',
    solid: 'place 0, row e, place 0 has e',
    layer: 'row e, place 0, place 0 has e',
  },
]
