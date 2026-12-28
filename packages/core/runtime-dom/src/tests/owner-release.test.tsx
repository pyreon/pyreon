/**
 * A page that is gone is not kept by its content (real V8 GC through
 * `--expose-gc`).
 *
 * Content waits for its owner, so every binding, slot and later mount knows the
 * boundary above it, and through it everything the page's own function has
 * captured. Once it is unmounted it has to let go: JSX that the module holds, a
 * promise that never settles and a chunk that never arrives outlive the page.
 */
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot } from '../index'
import { compilePlainModule, mountComponent } from './plain-harness'

const { Show, For, h, lazy, onMount, onUnmount } = core
const { signal } = reactivity
const PAGES = 8

const collect = async () => {
  for (let i = 0; i < 3; i++) {
    await new Promise((done) => setTimeout(done, 1))
    globalThis.gc!()
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  document.body.innerHTML = ''
})

// Page `i` shows `items[i]()`; `kept` holds on to what it is given.
const HEAD = `
const price = signal(1.5)
const label = signal('a')
writes.push(() => { price.set(price.peek() + 1); label.set(label.peek() + 'b') })
`

const PAGE = (content: string) => `
export const Page = (p) => {
  const big = { rows: new Array(100).fill(p.i), on: true }
  refs.push(new WeakRef(big))
  return <section><Show when={() => big.on}>${content}</Show></section>
}
export const App = () => <div><Show when={() => ready()}>{() => <Page i={n()}/>}</Show></div>`

// [what keeps something, declarations, the content of the page]
const CASES: [string, string, string][] = [
  ['JSX with an effect binding', 'const Row = () => { const v = <p>{() => label() + price()}</p>; kept.push(v); return v }', '{() => <Row/>}'],
  ['JSX with a text binding', 'const Row = () => { const v = <p>{label()}</p>; kept.push(v); return v }', '{() => <Row/>}'],
  ['JSX with a direct binding', 'const Row = () => { const v = <p>{price().toFixed(2)}</p>; kept.push(v); return v }', '{() => <Row/>}'],
  [
    'JSX whose text became JSX',
    `const Row = () => { const late = signal('x'); const v = <p>{late()}</p>; kept.push(v); writes[1] = () => { late.set(<i>{label()}</i>); late.set(<b>{label()}</b>) }; return v }`,
    '{() => <Row/>}',
  ],
  [
    'JSX with an accessor that shows text and then JSX',
    `const Row = () => { const late = signal(false); const v = <p>{() => { if (!late()) return 'x'; return <i>{() => label()}</i> }}</p>; kept.push(v); writes[1] = () => { late.set(true); label.set('c') }; return v }`,
    '{() => <Row/>}',
  ],
  ['JSX that the module holds', 'const items = Array.from({ length: 8 }, () => <p>{() => label()}</p>)\nkept.push(items)', '{items[p.i]}'],
  ['JSX without a binding that the module holds', 'const items = Array.from({ length: 8 }, () => <p>x</p>)\nkept.push(items)', '{items[p.i]}'],
  [
    'rows that are elements the module holds',
    'const items = Array.from({ length: 8 }, (_, id) => ({ id, el: <li>{() => label()}</li> }))\nkept.push(items)',
    '<For each={[items[p.i]]} by={(x) => x.id}>{(x) => x.el}</For>',
  ],
  ['an async component that never settles', 'const Row = () => new Promise((done) => kept.push(done))', '<Row/>'],
  ['an async component that never settles, through a prop', 'const Row = () => new Promise((done) => kept.push(done))', '<Row get={() => big.on}/>'],
  [
    'an async component that never settles, through its hooks',
    'const Row = (q) => { onMount(() => q.get()); onUnmount(() => q.get()); return new Promise((done) => kept.push(done)) }',
    '<Row get={() => big.on}/>',
  ],
]

describe('a page that is gone is not kept', () => {
  for (const [label, declarations, content] of CASES) {
    it(`by ${label}`, async () => {
      // Development records where each binding was created, and that holds the page.
      vi.stubEnv('NODE_ENV', 'production')
      const [ready, n] = [signal(false), signal(0)]
      const refs: WeakRef<object>[] = []
      const kept: unknown[] = []
      const writes: (() => void)[] = []
      const { exports } = compilePlainModule<{ App: () => unknown }>(
        `${HEAD}${declarations}${PAGE(content)}`,
        ['App'],
        { ready, n, refs, kept, writes, Show, For, WeakRef, onMount, onUnmount },
      )
      const { container, cleanup } = mountComponent(exports.App)
      for (let i = 0; i < PAGES; i++) {
        n.set(i)
        ready.set(true)
        for (const write of writes) write()
        expect(container.querySelector('section')).not.toBeNull()
        ready.set(false)
      }
      await collect()
      expect(refs).toHaveLength(PAGES)
      expect(kept.length).toBeGreaterThan(0)
      // An inline cache may still hold the last page or two.
      expect(refs.filter((r) => r.deref()).length).toBeLessThanOrEqual(2)
      cleanup()
    })
  }

  // Both render `<p>x</p>` on the server; in the browser they never get there.
  const NEVER: [string, (kept: unknown[], client: boolean) => unknown][] = [
    [
      'async component that never settles',
      (kept, client) => () => (client ? new Promise((done) => kept.push(done)) : Promise.resolve(h('p', null, 'x'))),
    ],
    [
      'async component that never settles, through a prop and its hooks',
      (kept, client) => (p: { get: () => unknown }) => {
        onMount(() => void p.get())
        onUnmount(() => void p.get())

        return client ? new Promise((done) => kept.push(done)) : Promise.resolve(h('p', null, 'x'))
      },
    ],
    [
      'lazy component whose chunk never arrives',
      (kept, client) =>
        lazy(() =>
          client
            ? new Promise<never>((done) => kept.push(done))
            : Promise.resolve({ default: () => h('p', null, 'x') as never }),
        ),
    ],
  ]
  for (const [label, make] of NEVER) {
    it(`by a hydrated ${label}`, async () => {
      vi.stubEnv('NODE_ENV', 'production')
      const refs: WeakRef<object>[] = []
      const kept: unknown[] = []
      const page = (ready: () => boolean, client: boolean) => {
        const Row = make(kept, client)
        const Page = () => {
          const big = { rows: new Array(100).fill(0), on: true }
          if (client) refs.push(new WeakRef(big))

          return h('section', null, h(Show, { when: () => big.on }, h(Row as never, { get: () => big.on })))
        }

        return h('div', null, h(Show, { when: ready }, h(Page, null))) as never
      }
      for (let i = 0; i < PAGES; i++) {
        const host = document.createElement('div')
        document.body.append(host)
        host.innerHTML = await renderToString(page(() => true, false))
        const ready = signal(true)
        const dispose = hydrateRoot(host, page(ready, true))
        expect(host.querySelector('p')).not.toBeNull()
        ready.set(false)
        dispose()
        host.remove()
      }
      await collect()
      expect(refs).toHaveLength(PAGES)
      expect(kept).toHaveLength(PAGES)
      expect(refs.filter((r) => r.deref()).length).toBeLessThanOrEqual(2)
    })
  }
})
