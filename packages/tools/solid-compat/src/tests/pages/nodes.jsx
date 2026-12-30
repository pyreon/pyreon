/** JSX that a list has again keeps its nodes, with what is typed into them. */
import { children, createEffect, createMemo, createSignal, indexArray, mapArray, Match, onCleanup, Switch } from 'solid-js'

export const log = []
const [names, setNames] = createSignal(['a', 'b', 'c'])
const [isLoading, setLoading] = createSignal(true)
const [last, setLast] = createSignal('z')
const Field = (props) => <input name={props.of} />
const Kids = (props) => { const shown = children(() => props.children); return <ol title={shown.toArray().length}>{shown()}</ol> }
const Wrap = (props) => <section>{props.children}</section>

export default function App() {
  const mapped = mapArray(names, (name, at) => <Field of={name + at()} />)
  const places = indexArray(names, (name, at) => <li>{at}:{name()}</li>)
  const later = mapArray(names, (name) => <Field of={'later ' + name} />)
  const ends = createMemo(() => [<b>first</b>, <b>{last()}</b>])
  const one = <Field of="one" />, two = <Field of="two" />
  const [isTurned, setTurned] = createSignal(false)
  createEffect(() => setTurned(last() === 'y'))

  return <div>
    <p>{mapped()}</p>
    <p>{isLoading() ? 'loading' : mapArray(names, (name) => <i>{name}</i>)()}</p>
    <p>{isLoading() ? 'loading' : later()}</p>
    <ul>{places()}</ul>
    <p>{isTurned() ? [two, 'then', one] : [one, 'then', two]}</p>
    <p>{names().map((name) => <u>{name}</u>)}</p>
    <Kids>{last()}<Field of="kid" />{names().length > 2 && <s>many</s>}</Kids>
    <Wrap>{names().map((name) => { createEffect(() => log.push('row ' + name)); onCleanup(() => log.push('row gone ' + name)); return <em>{name}</em> })}</Wrap>
    <Switch fallback="none">{names().length > 3 && <Match when={last() === 'y'}><hr /></Match>}<Match when={names().length > 0}><input name="chosen" /></Match></Switch>
    <p>{ends()}</p>
    <p>{[names().length, [' of ', [<q>{last()}</q>]]]}</p>
  </div>
}

export const steps = [
  ['turn round', () => setNames(['c', 'b', 'a'])],
  ['one more', () => setNames(['c', 'x', 'b', 'a'])],
  ['less', () => setNames(['b', 'a'])],
  ['ready', () => setLoading(false)],
  ['and more', () => setNames(['b', 'a', 'd'])],
  ['turned', () => setLast('y')],
  ['none', () => setNames([])],
  ['again', () => setNames(['a'])],
]
