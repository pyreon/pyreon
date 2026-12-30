/**
 * Random pages with content that leaves, some of it inside other content that leaves. The conditions change in any order,
 * also in the middle of a leave. When all has settled, a page shows what a page shows that starts with these values.
 */
import { For, h, onMount, Show, type ComponentFn } from '@pyreon/core'
import { batch, computed, effect, setErrorHandler, signal, type Signal } from '@pyreon/reactivity'
import { _b } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hydrateRoot, mount, Transition, TransitionGroup } from '../index'
import { compilePlainModule } from './plain-harness'

const NAMES = ['a', 'b', 'c', 'd', 'e', 'f'] as const
type Values = Record<(typeof NAMES)[number], number>

/** The same numbers for the same seed (mulberry32). */
function randomFrom(seed: number): () => number {
  let a = seed

  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const LEAVES = ['text', 'attribute', 'class', 'accessor', 'computed', 'effect']
const ALL = [...LEAVES, 'show', 'ternary', 'list', 'element', 'transition', 'transition', 'transition', 'group', 'group']

function randomPage(random: () => number): string {
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
  const value = () => `${pick(NAMES)}()`
  const parts: string[] = []
  const component = (body: string): string => {
    const name = `Part${parts.length}`
    parts.push(`const ${name} = () => { ${body} }`)

    return `<${name} />`
  }
  const make: Record<string, (inside: () => string) => string> = {
    text: () => `<p>{${value()}}</p>`,
    attribute: () => `<p title={${value()}}>x</p>`,
    class: () => `<p class={{ x: ${value()} % 2 === 0 }}>{${value()} + '!'}</p>`,
    accessor: () => `<p>{() => ${value()} + ${value()}}</p>`,
    computed: () =>
      component(`const k = computed(() => ${value()} * 2); const m = computed(() => k() + ${value()}, { equals: (p, q) => p === q }); return <p title={k()}>{m()}</p>`),
    effect: () => component(`const n = signal(0); onMount(() => { effect(() => { n.set(${value()}) }) }); return <u>{n()}</u>`),
    show: (inside) => `<Show when={() => ${value()} % 2 === 0}><div>${inside()}${inside()}</div></Show>`,
    ternary: (inside) => `<div>{${value()} % 2 ? <i>${inside()}</i> : <b>${inside()}</b>}</div>`,
    list: (inside) => `<ul><For each={() => rows(${value()})} by={(x) => x}>{(x) => <li>{x}${inside()}</li>}</For></ul>`,
    element: (inside) => `<section>${inside()}${inside()}{${value()}}</section>`,
    transition: (inside) => `<div><Transition show={() => ${value()} % 3 !== 0}><article>${inside()}${inside()}</article></Transition></div>`,
    group: (inside) => `<div><TransitionGroup items={() => rows(${value()})} by={(x) => x} render={(x) => <li>{x}${inside()}</li>} /></div>`,
  }
  const node = (depth: number): string => make[pick(depth === 0 ? LEAVES : ALL)]!(() => node(depth - 1))
  const page = Array.from({ length: 3 }, () => node(3)).join('')

  return `${parts.join('\n')}\nexport const App = () => <main>${page}</main>`
}

function world(source: string, values: Values, ssr = false) {
  const signals = Object.fromEntries(NAMES.map((name) => [name, signal(values[name])])) as Record<keyof Values, Signal<number>>
  const rows = (n: number) => Array.from({ length: n % 4 }, (_, i) => i)
  const names = { ...signals, computed, effect, For, onMount, rows, Show, signal, Transition, TransitionGroup }

  return { signals, App: compilePlainModule<{ App: ComponentFn }>(source, ['App'], names, { ssr }).exports.App }
}

/** Without the markers of a hydrated page, and the classes that an ended enter leaves as an empty attribute. */
const shown = (host: HTMLElement): string => host.innerHTML.replaceAll(/<!--.*?-->| class=""/g, '')

/** Every animation is over, also one that started when another ended. */
const settle = () => vi.advanceTimersByTime(20_000)

const told = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  setErrorHandler(told)
})

afterEach(() => {
  setErrorHandler(undefined as never)
  vi.useRealTimers()
  _b.l = null
})

// In the last two, content that leaves came back while the content around it was still leaving, and was not built again.
it.each([...Array.from({ length: 40 }, (_, i) => i + 1), 1549, 1753])('page %i', async (seed) => {
  const random = randomFrom(seed)
  const source = randomPage(random)
  const values = Object.fromEntries(NAMES.map((name) => [name, Math.floor(random() * 7)])) as Values
  const fresh = (): string => {
    const host = document.createElement('div')
    const stop = mount(h(world(source, values).App, null), host)
    settle()
    const page = shown(host)
    stop()

    return page
  }
  const host = document.createElement('div')
  document.body.append(host)
  const isHydrated = seed % 2 === 0
  if (isHydrated) host.innerHTML = await renderToString(h(world(source, values, true).App, null))
  const { App, signals } = world(source, values)
  const stop = isHydrated ? hydrateRoot(host, h(App, null)) : mount(h(App, null), host)

  for (let step = 0; step < 12; step++) {
    const change = () => {
      for (let left = 1 + Math.floor(random() * 3); left > 0; left--) {
        const name = NAMES[Math.floor(random() * NAMES.length)]!
        values[name] = Math.floor(random() * 7)
        signals[name].set(values[name])
      }
    }
    if (random() < 0.5) batch(change)
    else change()
    if (random() < 0.3) vi.advanceTimersToNextFrame()
    if (random() < 0.3 || step === 11) {
      settle()
      expect(shown(host), source).toBe(fresh())
      expect(_b.l).toBeNull()
    }
  }
  stop()
  expect(host.textContent).toBe('')
  expect(_b.l).toBeNull()
  expect(told).not.toHaveBeenCalled()
  host.remove()
})
