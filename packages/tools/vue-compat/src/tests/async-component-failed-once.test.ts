/**
 * One failed load of a `defineAsyncComponent` is one failure for every place on the page that waited for it, also while
 * the page hydrates. A new load starts with a new mount or an `<ErrorBoundary>` reset.
 */
import { type ComponentFn, ErrorBoundary, h, type VNodeChild } from '@pyreon/core'
import { disableHydrationWarnings, hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { defineAsyncComponent, Suspense } from '../index'
import { jsx } from '../jsx-runtime'

const wait = (ms = 0) => new Promise<void>((done) => setTimeout(done, ms))
const Loaded: ComponentFn = () => h('b', { class: 'loaded' }, 'loaded')
const Failed: ComponentFn<{ error: Error }> = (props) => h('u', null, props.error.message)

let box: HTMLElement
let unmount = (): void => {}

beforeEach(() => {
  disableHydrationWarnings()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  box = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  unmount()
  unmount = () => {}
  box.remove()
  vi.restoreAllMocks()
})

const texts = (selector: string) => Array.from(box.querySelectorAll(selector), (el) => el.textContent)

/** A loader that fails its first `failures` calls, `ms` late (`0`: at once). A load without end stops at 50. */
function flaky(failures: number, ms = 0) {
  const calls = { n: 0 }
  const loader = async (): Promise<{ default: ComponentFn }> => {
    const call = ++calls.n
    if (call > 50) return new Promise(() => {})
    if (ms > 0) await wait(ms)
    if (call <= failures) throw new Error(`offline ${call}`)

    return { default: Loaded }
  }

  return { calls, loader }
}

const inSuspense = (child: VNodeChild) => jsx(Suspense as unknown as ComponentFn, { fallback: h('i', null, 'wait'), children: child })
const alone = (child: VNodeChild) => child

const cases = [true, false].flatMap((suspensible) =>
  [2, 3].flatMap((places) => [0, 10].flatMap((ms) => [alone, inSuspense].map((around) => ({ suspensible, places, ms, around })))),
)

describe.each(cases)('suspensible: $suspensible, $places places, $ms ms, $around.name', ({ suspensible, places, ms, around }) => {
  const page = (place: () => VNodeChild) => h('div', null, ...Array.from({ length: places }, place))

  /** Show the page: hydrated from what the server made of it, or mounted. Then wait until the load has ended. */
  async function show(how: string, load: ReturnType<typeof flaky>, tree: (Page: ComponentFn) => VNodeChild, errorComponent?: typeof Failed) {
    const define = (loader: typeof load.loader) => defineAsyncComponent({ loader, suspensible, ...(errorComponent && { errorComponent }) })
    if (how === 'hydrated') {
      const onServer = define(flaky(0).loader)
      // The server waits for every async component. These tests run as a browser, which does not.
      await onServer.__load()
      box.innerHTML = await renderToString(tree(onServer) as never)
      expect(texts('.loaded')).toHaveLength(places)
      unmount = hydrateRoot(box, tree(define(load.loader)) as never)
    } else unmount = mount(tree(define(load.loader)), box)
    await wait(ms + 30)
  }

  it.each(['hydrated', 'mounted'])('%s: is loaded once, and every place shows the error', async (how) => {
    const load = flaky(Number.POSITIVE_INFINITY, ms)
    await show(how, load, (Page) => page(() => around(h(Page, null))), Failed)
    expect(load.calls.n).toBe(1)
    expect(texts('u')).toEqual(Array.from({ length: places }, () => 'offline 1'))
    expect(texts('.loaded, i')).toEqual([])
  })

  it.each(['hydrated', 'mounted'])('%s: without an errorComponent every boundary gets the error, and a reset loads again', async (how) => {
    const load = flaky(1, ms)
    const resets: (() => void)[] = []

    const fallback = (error: unknown, reset: () => void) => {
      resets.push(reset)

      return h('s', null, (error as Error).message)
    }

    await show(how, load, (Page) => page(() => h(ErrorBoundary, { fallback, children: () => around(h(Page, null)) })))
    expect(load.calls.n).toBe(1)
    expect(texts('s')).toEqual(Array.from({ length: places }, () => expect.stringContaining('offline 1')))
    for (const reset of resets.splice(0)) reset()
    await wait(ms + 30)
    expect(load.calls.n).toBe(2)
    expect(texts('.loaded')).toHaveLength(places)
  })
})
