/** What a component makes of its props follows them, and runs only for those it reads. */
import { children, createEffect, createMemo, createReaction, createResource, createSelector, createSignal, Index, mapArray, mergeProps, onMount, splitProps } from 'solid-js'

export const log = []
const [n, setN] = createSignal(1)
const [other, setOther] = createSignal('a')
const [more, setMore] = createSignal({ title: 'first' })

const Kid = (props) => {
  const ten = createMemo(() => { log.push('ten'); return props.n * 10 })
  const next = createMemo(() => ten() + 1)
  const isBig = createMemo(() => { log.push('is big'); return ten() > 15 })
  const is = createSelector(() => props.n)
  const [own, rest] = splitProps(props, ['n'])
  const all = mergeProps({ n: 7, size: 'm', title: 'none' }, props)
  const rows = mapArray(() => [props.n, 0], (it) => it * 10)
  const content = children(() => props.children)
  const [data] = createResource(() => props.n, (it) => it * 100)
  const [copy, setCopy] = createSignal(0)
  createEffect(() => log.push('n ' + props.n))
  createEffect(() => log.push('other ' + props.other))
  createEffect(() => log.push('big ' + isBig()))
  createEffect(() => { setCopy(props.n) })
  createReaction(() => log.push('changed'))(() => props.n)

  onMount(() => log.push('mount ' + props.n))
  log.push([Object.keys(props).join(), 'n' in props, 'x' in props, Object.keys(rest).join(), Object.keys(all).sort().join()].join(' '))

  return <section>
    <p>{next()} {is(1) ? 'one' : 'another'} {own.n} {rest.other} {all.n} {all.size} {all.title} {rows().join('+')} {data()} {copy()}</p>
    <p>{content()}</p>
    <Index each={[props.n]}>{(it) => <b>{it()}</b>}</Index>
    <Leaf {...rest} n={own.n + 1} />
    <Leaf {...all} />
  </section>
}

const Leaf = (props) => { log.push('leaf'); return <i title={props.title}>{props.n} {props.other}</i> }

export default function App() {
  return <main><Kid n={n()} other={other()} {...more()}><i>{n()}</i>{other()}</Kid></main>
}

export const steps = [
  ['n', () => setN(2)],
  ['same', () => setN(2)],
  ['other', () => setOther('b')],
  ['another spread', () => setMore({ title: 'second', other: 'c' })],
  ['a smaller spread', () => setMore({})],
]

export const differs = [
  {
    step: 'n',
    why: 'An effect that hears of a change through a memo runs after those that hear of it directly.',
    what: 'log',
    solid: 'ten, is big, big true, changed, n 2',
    layer: 'ten, is big, changed, n 2, big true',
  },
]
