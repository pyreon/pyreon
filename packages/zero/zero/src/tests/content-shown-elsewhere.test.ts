// @vitest-environment happy-dom
/**
 * Content waits for the boundary that SHOWS it, also when the JSX stands
 * somewhere else: a `const` in a page, or an element passed as a prop.
 *
 * An element that shows only what the compiler knows (text, components, a signal of
 * the file) is built where it is mounted (#5433), so its bindings belong to the
 * `<Show>` that displays it. One that calls something, `{price().toFixed(2)}`, is
 * built where its JSX stands: it belongs to the page (the router's view, a list row,
 * an outer condition), runs once more with the value the `<Show>` removes it for,
 * and keeps that text. Written as a function, `() => <p>…</p>`, it is content too.
 *
 * That run is counted here: its error would be dropped, because the same update
 * removes the binding.
 */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import * as router from '@pyreon/router'
import * as dom from '@pyreon/runtime-dom'
import { transformWithOxc } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'

type Mode = 'compiled' | 'h()'
type Price = { toFixed(digits: number): string; toString(): string } | null

// `price` and `priced` are declared in the source: `{price().toFixed(2)}` is a
// direct binding then. Without the compiler a read has to be an accessor.
// The import tells the compiler whose `signal` it is; `start` takes it out again.
const PARTS = `
import { computed, effect, signal } from '@pyreon/reactivity'
const price = signal(start)
const priced = computed(() => price() !== gone && price() !== null)
made.price = price
const Reads = () => { effect(() => { price().toFixed(2) }); return <b>e</b> }
const none = () => <i>none</i>
`

const SHOWN: [string, (content: string) => string][] = [
  ['a const, in a Show', (content) => `const Page = () => { const view = ${content}; return <section><Show when={() => priced()} fallback={none()}>{view}</Show></section> }`],
  ['a const, in a Match', (content) => `const Page = () => { const view = ${content}; return <section><Switch fallback={none()}><Match when={() => priced()}>{view}</Match></Switch></section> }`],
  ['a prop, in a Show', (content) => `const Panel = (p) => <section><Show when={() => priced()} fallback={none()}>{p.body}</Show></section>
const Page = () => <Panel body={${content}}/>`],
  ['a prop of a prop', (content) => `const Inner = (p) => <Show when={() => priced()} fallback={none()}>{p.body}</Show>
const Panel = (p) => <section><Inner body={p.body}/></section>
const Page = () => <Panel body={${content}}/>`],
]

const read = (mode: Mode): string => (mode === 'compiled' ? 'price()' : '() => price()')

/** Each of them calls something, so the compiled element stands where it is written. */
const CALLS: [string, (mode: Mode) => string, string][] = [
  ['a method call', (mode) => `<p>{${read(mode)}.toFixed(2)}</p>`, '<p>1.50</p>'],
  ['an expression', (mode) => `<p>{${read(mode).replace('price()', "'= ' + price()")}.toFixed(2)}</p>`, '<p>= 1.50</p>'],
  ['an attribute', (mode) => `<p title={${read(mode)}.toFixed(2)}>x</p>`, '<p title="1.50">x</p>'],
]

const CONTENT: [string, (mode: Mode) => string, string][] = [
  ...CALLS.map(([label, content, html]): (typeof CALLS)[number] => [`${label}, in a function`, (mode) => `() => ${content(mode)}`, html]),
  ['a signal', (mode) => `<p>{${mode === 'compiled' ? 'price()' : '() => String(price())'}}</p>`, '<p>1.50</p>'],
  ['a component with an effect', () => '<p><Reads/></p>', '<p><b>e</b></p>'],
]

// What the page itself is in.
const AROUND: [string, string][] = [
  ['a page of the router', `const App = () => <RouterProvider router={createRouter({ routes: [{ path: '/', component: Page }], mode: 'hash' })}><RouterView/></RouterProvider>`],
  ['a list row', 'const App = () => <For each={() => [1]} by={(x) => x}>{() => <Page/>}</For>'],
  ['another Show', 'const App = () => <Show when={() => yes()}><Page/></Show>'],
]

async function start(source: string, mode: Mode, scope: Record<string, unknown>): Promise<HTMLElement> {
  const code = mode === 'compiled' ? transformJSX(source, 'elsewhere.tsx').code : source
  const js = await transformWithOxc(code.replace(/^import[^\n]*\n/gm, ''), 'elsewhere.jsx', {
    jsx: { runtime: 'classic', pragma: 'h', pragmaFrag: 'Fragment' },
  })
  const all = { ...router, ...reactivity, ...core, ...dom, ...scope }
  const App = new Function(...Object.keys(all), `${js.code}\nreturn App`)(...Object.values(all)) as core.ComponentFn
  const host = document.createElement('div')
  document.body.append(host)
  open.push(dom.mount(core.h(App, {}), host))

  return host
}

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0)) close()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** Shows the page, hides the content with each wrong value and brings it back. `later`: the content from then on. */
async function check(source: string, mode: Mode, html: string, later: (price: string) => string, runs: string[]): Promise<void> {
  const doomed: string[] = []
  const errors: unknown[] = []
  vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args))
  const at = (n: number): Price => ({ toFixed: (digits) => n.toFixed(digits), toString: () => n.toFixed(2) })
  const run = (): string => String(doomed.push('ran'))
  // `{price()}` alone runs nothing of the page: it only turns the value into text.
  const gone: Price = { toFixed: run, toString: () => 'gone' }
  const made: { price?: { set(v: Price): void } } = {}
  const host = await start(source, mode, { start: at(1.5), gone, made, yes: () => true })
  const shows = () => host.querySelector('section')?.innerHTML.replace(/<!--[^>]*-->/g, '')
  expect(shows()).toBe(html)
  // Both ways a value can be wrong for the content; back in between, on the same page.
  for (const bad of [gone, null, gone]) {
    made.price!.set(bad)
    expect(shows()).toBe('<i>none</i>')
    made.price!.set(at(2.5))
    expect(shows()).toBe(later('2.50'))
    reactivity.batch(() => made.price!.set(bad))
    expect(shows()).toBe('<i>none</i>')
    made.price!.set(at(1.5))
    expect(shows()).toBe(later('1.50'))
  }
  expect(doomed).toEqual(runs)
  expect(errors).toEqual([])
}

for (const [where, app] of AROUND) {
  describe(`${where}, content that is made`, () => {
    for (const [shown, page] of SHOWN) {
      const source = (content: string): string => `${PARTS}${page(content)}\n${app}`
      for (const mode of ['compiled', 'h()'] as const) {
        for (const [label, content, html] of CONTENT) {
          it(`as ${shown}: ${label} does not run for the value that removes it (${mode})`, () =>
            check(source(content(mode)), mode, html, (price) => html.replace('1.50', price), []))
        }
      }
      for (const [label, content, html] of CALLS) {
        it(`as ${shown}: ${label} does not run for the value that removes it (h())`, () =>
          check(source(content('h()')), 'h()', html, (price) => html.replace('1.50', price), []))
        it(`as ${shown}: ${label} runs once more, and keeps that text (compiled)`, () =>
          check(source(content('compiled')), 'compiled', html, () => html.replace('1.50', '1'), ['ran']))
      }
    }
  })
}
