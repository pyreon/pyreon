/** Signals, effects and memos without a page: in a root, and at the top of a module. */
import { batch, createComputed, createDeferred, createEffect, createMemo, createReaction, createRenderEffect, createRoot, createSelector, createSignal, from, getListener, getOwner, indexArray, mapArray, observable, on, onCleanup, onMount, runWithOwner, untrack } from 'solid-js'

export const log = []
const [a, setA] = createSignal(1), [b, setB] = createSignal(10)
const [list, setList] = createSignal(['x', 'y'])
const [same, setSame] = createSignal(0, { equals: false })
const [near, setNear] = createSignal(1, { equals: (one, two) => Math.abs(one - two) < 2 })
const say = (...parts) => log.push(parts.map((it) => (Array.isArray(it) ? it.join('+') : String(it))).join(' '))

const end = createRoot((dispose) => {
  createEffect(() => say('effect', a()))
  createRenderEffect(() => say('render effect', a()))
  createComputed(() => say('computed', a()))
  createEffect((last) => { say('last', last); return a() }, 'none')
  createEffect(on(a, (now, before, value) => { say('on', now, before, value); return now * 2 }))
  createEffect(on([a, b], (now, before) => say('on both', now, before ?? 'nothing')))
  createEffect(on(a, () => say('deferred on', b()), { defer: true }))
  createEffect(() => { b(); say('untracked', untrack(a), getListener() === null, untrack(() => getListener() === null)) })
  createEffect(() => { onCleanup(() => say('end of', untrack(a))); a() })
  createEffect(() => { a(); createEffect(() => say('nested', b())); onCleanup(() => say('outer ends')) })
  const is = createSelector(a)
  for (const key of [1, 2, 3]) createEffect(() => say('selected', key, is(key)))
  const over = createSelector(a, (key, value) => value > key)
  createEffect(() => say('over one', over(1)))
  const later = createDeferred(() => a() * 3)
  createEffect(() => say('later', later()))
  createEffect(() => { same(); say('same') })
  createEffect(() => say('near', near()))
  const mapped = mapArray(list, (item, at) => { say('map', item); onCleanup(() => say('unmap', item)); createEffect(() => say(item, 'at', at())); return item.toUpperCase() })
  createEffect(() => say('mapped', mapped()))
  const places = indexArray(list, (item, at) => { say('place', at); onCleanup(() => say('no place', at)); return () => item() + at }, { fallback: () => () => 'empty' })
  createEffect(() => say('places', places().map((it) => it())))
  const track = createReaction(() => say('changed'))
  track(() => a())
  onMount(() => say('mounted', a()))
  onCleanup(() => say('root ends'))
  const twice = from(observable(a))
  createEffect(() => say('observed', twice()))
  const clock = from((set) => { set('started'); return () => say('stopped') })
  createEffect(() => say('from', clock()))
  setB(11)
  say('root made', a(), b())

  return dispose
})

let owner

const drop = createRoot((dispose) => {
  owner = getOwner()
  createRoot((inner) => { createEffect(() => say('own root', a())); onCleanup(() => say('own root ends')); log.push('inner ' + typeof inner) })

  return dispose
})

// An effect that writes what it reads comes to rest.
const [up, setUp] = createSignal(0)
createRoot(() => createEffect(() => { if (up() < 3) setUp(up() + 1); say('up', up()) }))

export default function App() {
  return <p>{a()} {createMemo(() => a() + b())()} {String(getOwner() !== null)}</p>
}

export const steps = [
  ['a', () => setA(2)],
  ['same a', () => setA(2)],
  ['by function', () => say('returns', setA((it) => it + 1))],
  ['b', () => setB(12)],
  ['batch', () => batch(() => { setA(4); setB(13); say('inside', a(), b()); batch(() => setA(5)); say('still inside') })],
  ['same', () => { setSame(0); setSame((it) => it) }],
  ['near', () => { setNear(2); setNear(3) }],
  ['list', () => setList(['y', 'z'])],
  ['no list', () => setList([])],
  ['run with owner', () => runWithOwner(owner, () => { createEffect(() => say('late', a())); onCleanup(() => say('late ends')) })],
  ['late', () => setA(6)],
  ['drop', () => drop()],
  ['end roots', () => { end(); setA(7); setB(14) }],
]

const ORDER =
  'Solid takes a reader out of the list of a signal by putting the last one in its place, so its order changes with every update. Here it stays, and computations run in the order in which they were made.'

const MAP = 'A map that an effect reads is made again before that effect, here as soon as the list changes.'

export const differs = [
  {
    step: 'a',
    why: ORDER,
    what: 'log',
    solid: 'computed 2, render effect 2, changed, effect 2, last 1, on 2 1 2, on both 2+11 1+11, deferred on 11, end of 2, outer ends, own root 2, selected 1 false, selected 2 true, over one true, nested 11, observed 2, later 6',
    layer: 'render effect 2, computed 2, changed, effect 2, last 1, on 2 1 2, on both 2+11 1+11, deferred on 11, end of 2, outer ends, own root 2, selected 1 false, selected 2 true, later 6, over one true, nested 11, observed 2',
  },
  {
    step: 'by function',
    why: ORDER,
    what: 'log',
    solid: 'computed 3, render effect 3, effect 3, last 2, on 3 2 4, on both 3+11 2+11, deferred on 11, end of 3, outer ends, own root 3, selected 3 true, selected 2 false, nested 11, observed 3, returns 3, later 9',
    layer: 'render effect 3, computed 3, effect 3, last 2, on 3 2 4, on both 3+11 2+11, deferred on 11, end of 3, outer ends, own root 3, selected 2 false, selected 3 true, later 9, nested 11, observed 3, returns 3',
  },
  {
    step: 'b',
    why: ORDER,
    what: 'log',
    solid: 'on both 3+12 3+11, untracked 3 false true, nested 12',
    layer: 'untracked 3 false true, on both 3+12 3+11, nested 12',
  },
  {
    step: 'batch',
    why: ORDER,
    what: 'log',
    solid: 'inside 4 13, still inside, computed 5, render effect 5, own root 5, effect 5, last 3, on 5 3 6, deferred on 13, end of 5, outer ends, on both 5+13 3+12, untracked 5 false true, selected 3 false, observed 5, nested 13, later 15',
    layer: 'inside 4 13, still inside, render effect 5, computed 5, effect 5, last 3, on 5 3 6, deferred on 13, end of 5, outer ends, own root 5, on both 5+13 3+12, untracked 5 false true, selected 3 false, later 15, nested 13, observed 5',
  },
  {
    step: 'list',
    why: MAP,
    what: 'log',
    solid: 'unmap x, map z, mapped Y+Z, places y0+z1, y at 0, z at 1',
    layer: 'unmap x, map z, z at 1, mapped Y+Z, y at 0, places y0+z1',
  },
  {
    step: 'no list',
    why: MAP,
    what: 'log',
    solid: 'unmap y, unmap z, mapped , no place 0, no place 1, places empty',
    layer: 'unmap y, unmap z, no place 0, no place 1, mapped , places empty',
  },
  {
    step: 'late',
    why: ORDER,
    what: 'log',
    solid: 'computed 6, render effect 6, outer ends, own root 6, effect 6, last 5, on 6 5 10, deferred on 13, end of 6, on both 6+13 5+13, late 6, nested 13, observed 6, later 18',
    layer: 'render effect 6, computed 6, effect 6, last 5, on 6 5 10, deferred on 13, end of 6, outer ends, own root 6, on both 6+13 5+13, late 6, later 18, nested 13, observed 6',
  },
]
