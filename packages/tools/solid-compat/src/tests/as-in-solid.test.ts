/**
 * The same pages in `solid-js` 1.9 and in this layer. Each file in `pages/` is compiled twice: by `babel-preset-solid` for Solid,
 * and by the build step of `pyreon({ compat: 'solid' })` for the layer. After each step both have to show the same nodes, those
 * that were there before and new ones, the same focus, and to have run the same effects in the same order.
 */
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { loadStreamed } from '@pyreon/test-utils/load-streamed'
import { readAll } from '@pyreon/test-utils/server'
import * as SolidWeb from 'solid-js/web/dist/web.js'
import * as Layer from '../index'
import { jsx } from '../jsx-runtime'

interface Page {
  default: Layer.Component
  log: string[]
  steps: [name: string, run: (page: HTMLElement) => unknown][]
  /** Where a step is not what it is in Solid, and why. The layer and Solid have to do exactly this. */
  differs?: { step: string; why: string; what: 'log' | 'dom'; solid: string; layer: string }[]
  /** Called for a page of a server, which has to get its answers without a step. */
  sent?: () => void
  /** What the layer says in the console of a developer while it takes the page of a server over, and Solid does not. */
  says?: string[]
}

declare global {
  interface ImportMeta {
    /** Vite has the modules of a folder under it. */
    glob: <T>(pattern: string, options: { query: string }) => Record<string, () => Promise<T>>
  }
}

const read = (glob: Record<string, () => Promise<Page>>) => (name: string) => (glob[`./pages/${name}.jsx`] as () => Promise<Page>)()
const pages = {
  solid: import.meta.glob<Page>('./pages/*.jsx', { query: '?solid' }),
  layer: import.meta.glob<Page>('./pages/*.jsx', { query: '?layer' }),
}
/** Each run needs modules of its own: the state of a page is in its module. */
const sentPages = {
  string: {
    solid: import.meta.glob<Page>('./pages/*.jsx', { query: '?solid=string' }),
    layer: import.meta.glob<Page>('./pages/*.jsx', { query: '?layer=string' }),
  },
  stream: {
    solid: import.meta.glob<Page>('./pages/*.jsx', { query: '?solid=stream' }),
    layer: import.meta.glob<Page>('./pages/*.jsx', { query: '?layer=stream' }),
  },
}
const names = Object.keys(pages.solid).map((path) => path.slice('./pages/'.length, -'.jsx'.length))

/** Prints a page with a number for each element: the same one while it is the same element. */
function printer(): (page: Node) => string {
  const numbers = new WeakMap<Element, number>()
  let made = 0
  const print = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent ?? ''
    if (!(node instanceof Element)) return ''
    if (!numbers.has(node)) numbers.set(node, ++made)
    // The layer writes the first state of a field as its attribute or content too, for the reset of a form.
    const field = node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement ? node : undefined
    // An empty `class` is as good as none, and its names may have any order.
    const attributes = [...node.attributes]
      .map(({ name, value }) => [name, name === 'class' ? value.split(' ').toSorted().join(' ') : value])
      .filter(([name, value]) => (name === 'class' ? value !== '' : name !== 'selected' && !(field && (name === 'value' || name === 'checked'))))
      .map(([name, value]) => ` ${name}="${value}"`)
      .toSorted()
      .join('')
    const typed = field ? ` now="${node instanceof HTMLInputElement && node.type === 'checkbox' ? node.checked : field.value}"` : ''
    const focus = document.activeElement === node ? ' focus' : ''

    return `<${node.localName} ${numbers.get(node)}${attributes}${typed}${focus}>${field instanceof HTMLTextAreaElement ? '' : [...node.childNodes].map(print).join('')}</>`
  }

  return (page) => [...page.childNodes].map(print).join('')
}

interface Shown {
  step: string
  dom: string
  log: string
}

let page: HTMLElement
let errors: unknown[]

beforeEach(() => {
  page = document.body.appendChild(document.createElement('div'))
  errors = []
  for (const kind of ['error', 'warn'] as const) vi.spyOn(console, kind).mockImplementation((...args) => void errors.push(args))
})

afterEach(() => {
  page.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Shows a page and takes its steps. `ms`: how long it gets after each of them, by a clock that no other work slows down. */
async function run({ log, steps }: Page, show: () => () => void, ms: number): Promise<Shown[]> {
  vi.useFakeTimers()
  const later = () => vi.advanceTimersByTimeAsync(ms)
  const print = printer()
  const shown: Shown[] = []
  const note = (step: string) => shown.push({ step, dom: print(page), log: log.splice(0).join(', ') })
  const end = show()
  await later()
  note('start')
  // Typed text and the focus are in an element only while that stays.
  const input = page.querySelector('input')
  if (input) {
    input.focus()
    input.value = 'typed'
  }
  for (const [name, step] of steps) {
    await Promise.all([step(page), later()])
    note(name)
  }
  end()
  await later()
  note('end')
  vi.useRealTimers()

  return shown
}

const inSolid = ({ default: App }: Page) => () => SolidWeb.render(() => SolidWeb.createComponent(App as never, {}) as never, page)

/** A server tells its log of an error that a boundary took. */
const isNoReport = (args: unknown): boolean => !String((args as unknown[])[0]).startsWith('[Pyreon SSR] <ErrorBoundary> caught an error')

/** Settled: long enough for the requests of a page. */
const SETTLED = 40

describe.each(names)('pages/%s', (name) => {
  it('is what it is in Solid, after each step', async () => {
    const theirs = await read(pages.solid)(name)
    const solid = await run(theirs, inSolid(theirs), 5)
    page.replaceChildren()
    const ours = await read(pages.layer)(name)
    const layer = await run(ours, () => Layer.render(() => jsx(ours.default, {}), page), 5)
    for (const { step, what, solid: theirValue, layer: ourValue } of ours.differs ?? []) {
      const at = solid.find((it) => it.step === step) as Shown
      expect(at[what]).toBe(theirValue)
      at[what] = ourValue
    }
    expect(layer).toEqual(solid)
    expect(errors).toEqual([])
  })

  it.each(['string', 'stream'] as const)('goes on from the page of a server, sent as a %s, as it does in Solid', async (how) => {
    const theirs = await read(sentPages[how].solid)(name)
    theirs.sent?.()
    const solid = await run(theirs, inSolid(theirs), SETTLED)
    for (const { step, what, layer } of theirs.differs ?? []) if (what === 'dom') (solid.find((it) => it.step === step) as Shown).dom = layer
    page.remove()
    const ours = await read(sentPages[how].layer)(name)
    ours.sent?.()
    const app = () => jsx(ours.default, {})
    const html = how === 'string' ? await renderToString(app()) : await readAll(renderToStream(app()))
    page = loadStreamed(html)
    ours.log.length = 0
    const sent = new Set(page.querySelectorAll('*'))
    const layer = await run(ours, () => Layer.hydrate(app, page), SETTLED)
    expect(layer.map(({ step, dom }) => ({ step, dom }))).toEqual(solid.map(({ step, dom }) => ({ step, dom })))
    expect(sent.size).toBeGreaterThan(0)
    expect(errors.filter(isNoReport).map(String)).toEqual(ours.says ?? [])
  })
})
