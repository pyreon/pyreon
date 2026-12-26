/**
 * An accessor child (`{() => …}`) can answer with something else on every update:
 * nothing, a text, an element, a list, another accessor, a component. Random
 * programs switch between them, with one or two writes per update, and some write
 * in the accessor's first run what it has read (#5499).
 *
 * The page has to be what a pure function of the signals says, one update calls the
 * accessor once at most, and nothing stays after the unmount. In 0.59 one program in
 * six was wrong right after the mount.
 */
import { type ComponentFn, h, Show, type VNodeChild, type VNodeChildAccessor } from '@pyreon/core'
import { batch, type Signal, signal } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import { mount } from '../index'

/** What the accessor can answer with for the text `t`, and how it looks on the page. */
const KINDS: ((t: string) => [VNodeChild, string])[] = [
  () => [null, ''],
  () => [[], ''],
  (t) => [t, t],
  (t) => [h('b', null, t), `<b>${t}</b>`],
  (t) => [[1, 2].map((k) => h('i', { key: `${t} ${k}` }, t)), `<i>${t}</i><i>${t}</i>`],
  (t) => [[t, h('u', null, t)], `${t}<u>${t}</u>`],
  (t) => [() => t, t],
  (t) => [h((() => h('em', null, t)) as ComponentFn, null), `<em>${t}</em>`],
  (t) => [h(Show, { when: true }, h('s', null, t)), `<s>${t}</s>`],
]

/** Where the accessor stands. */
const PLACES: [(f: VNodeChildAccessor) => VNodeChild, (content: string) => string][] = [
  [(f) => h('p', null, f), (content) => `<p>${content}</p>`],
  [(f) => h('p', null, f, 'z'), (content) => `<p>${content}z</p>`],
  [(f) => f, (content) => content],
]

const random = (seed: number) => {
  let state = (seed * 2654435761) % 4294967296

  return (n: number): number => {
    state = (state * 1664525 + 1013904223) % 4294967296

    return Math.floor((state / 4294967296) * n)
  }
}

const readers = (s: Signal<number>): number => s.debug().subscriberCount

function program(seed: number, writesFirst: boolean): void {
  const rnd = random(seed)
  const signals = Array.from({ length: 3 }, () => signal(rnd(KINDS.length)))
  const [kind, x, y] = signals as [Signal<number>, Signal<number>, Signal<number>]
  // Which of the other two is read depends on the first: the reads change with the answer.
  const other = Array.from(KINDS, () => (rnd(2) === 0 ? x : y))
  const answer = (at: number, value: number) => KINDS[at]!(`${at}.${value}`)
  const now = () => answer(kind.peek(), other[kind.peek()]!.peek())[1]
  let calls = 0
  let request = writesFirst ? { to: signals[rnd(3)]!, value: rnd(KINDS.length) } : null

  // The cast: one kind answers with another accessor, which the type leaves out and the runtime mounts.
  const accessor = ((): VNodeChild => {
    calls++
    const at = kind()
    const value = other[at]!()
    const wanted = request
    request = null
    wanted?.to.set(wanted.value)

    return answer(at, value)[0]
  }) as VNodeChildAccessor

  const [place, look] = PLACES[rnd(PLACES.length)]!
  const root = document.createElement('div')
  const page = () => root.innerHTML.replace(/<!--[^>]*-->/g, '')
  const stop = mount(place(accessor), root)
  expect(page(), `seed ${seed}, mounted`).toBe(look(now()))
  expect(calls, `seed ${seed}, calls at the mount`).toBeLessThanOrEqual(writesFirst ? 2 : 1)

  for (let step = 0; step < 6; step++) {
    calls = 0
    batch(() => {
      for (let i = rnd(2); i >= 0; i--) signals[rnd(3)]!.set(rnd(KINDS.length))
    })
    expect(page(), `seed ${seed}, step ${step}`).toBe(look(now()))
    expect(calls, `seed ${seed}, calls in step ${step}`).toBeLessThanOrEqual(1)
  }

  stop()
  expect(root.childNodes, `seed ${seed}, unmounted`).toHaveLength(0)
  expect(signals.map(readers), `seed ${seed}, readers left`).toEqual([0, 0, 0])
}

describe('an accessor that answers with something else on every update', () => {
  it.each([
    ['plain', false],
    ['its first run writes what it has read', true],
  ])('shows it, in 300 random programs: %s', (_name, writesFirst) => {
    for (let seed = 1; seed <= 300; seed++) program(seed, writesFirst)
  })
})
