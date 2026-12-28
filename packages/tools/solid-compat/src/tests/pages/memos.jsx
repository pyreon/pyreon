/** Memos: when they are computed, and who hears of it. */
import { batch, createEffect, createMemo, createRoot, createSignal, onCleanup, Show, untrack } from 'solid-js'
export const log = []
const [n, setN] = createSignal(3)
const [m, setM] = createSignal(1)
const noted = (name, value) => { log.push(name + ' ' + JSON.stringify(value)); return value }
export default function App() {
  const isBig = createMemo(() => noted('big', n() > 2))
  const box = createMemo(() => noted('box', { big: isBig() }))
  const sum = createMemo(() => noted('sum', n() + m() + (isBig() ? 100 : 0)))
  createMemo(() => noted('nobody reads it', n()))
  const steps = createMemo((last) => noted('steps', last + n()), 0)
  const always = createMemo(() => { m(); return noted('always', 1) }, undefined, { equals: false })
  const near = createMemo(() => n(), undefined, { equals: (a, b) => Math.abs(a - b) < 2 })
  const inner = createMemo(() => { const own = createMemo(() => noted('own', n() * m())); onCleanup(() => log.push('inner gone')); return m() > 1 ? own : () => 'none' })
  createEffect(() => log.push('effect ' + box().big + ' ' + sum()))
  createEffect(() => { always(); log.push('always again') })
  const late = createMemo(() => { if (m() === 9) throw new Error('nine'); return 'fine ' + m() })
  return <div>
    <p>{String(box().big)} {sum()} {steps()} {near()} {inner()()}</p>
    <Show when={m() < 5}><b>{late()}</b></Show>
  </div>
}
export const steps = [
  ['still big', () => setN(5)],
  ['small', () => setN(1)],
  ['both', () => batch(() => { setN(8); setM(2) })],
  ['read in a batch', () => batch(() => { setN(9); log.push('sees ' + n()); setN(8) })],
  ['near', () => setN(9)],
  ['m', () => setM(3)],
  ['hidden', () => setM(6)],
]
const ORDER = 'What reads a value runs in the order in which it was made. In Solid the order changes when a reader is taken out of the list of a signal.'
const TWICE = 'A memo inside another one may be computed once before that takes it away.'
export const differs = [
  {
    step: 'both',
    why: TWICE + ' ' + ORDER,
    what: 'log',
    solid: 'steps 17, big true, box {"big":true}, sum 110, nobody reads it 8, inner gone, own 16, always 1, effect true 110, always again',
    layer: 'big true, box {"big":true}, sum 110, nobody reads it 8, steps 17, own 16, always 1, inner gone, own 16, effect true 110, always again',
  },
  {
    step: 'read in a batch',
    why: ORDER,
    what: 'log',
    solid: 'sees 9, nobody reads it 8, steps 25, big true, sum 110, own 16',
    layer: 'sees 9, big true, sum 110, nobody reads it 8, steps 25, own 16',
  },
  {
    step: 'm',
    why: ORDER,
    what: 'log',
    solid: 'inner gone, own 27, always 1, sum 112, always again, effect true 112',
    layer: 'sum 112, always 1, inner gone, own 27, effect true 112, always again',
  },
  {
    step: 'hidden',
    why: ORDER,
    what: 'log',
    solid: 'inner gone, own 54, always 1, sum 115, always again, effect true 115',
    layer: 'sum 115, always 1, inner gone, own 54, effect true 115, always again',
  },
]
