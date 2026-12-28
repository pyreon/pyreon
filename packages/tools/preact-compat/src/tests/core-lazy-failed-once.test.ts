/** `lazy` of `@pyreon/core` in a Preact page: one failed load is one failure for every place that waited for it. */
import { type ComponentFn, ErrorBoundary, h, lazy } from '@pyreon/core'
import { disableHydrationWarnings, hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { Suspense } from '../index'
import { jsx } from '../jsx-runtime'

const wait = (ms = 0) => new Promise<void>((done) => setTimeout(done, ms))
const Loaded: ComponentFn = () => jsx('p', { children: 'loaded' })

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

/** A `<Suspense>` in every place, with an `<ErrorBoundary>` around it or without. */
function tree(Page: ComponentFn, places: number, isCaught: boolean) {
  const place = () => {
    const waiting = jsx(Suspense as unknown as ComponentFn, { fallback: jsx('i', { children: 'wait' }), children: jsx(Page, {}) })
    if (!isCaught) return waiting

    return jsx(ErrorBoundary as unknown as ComponentFn, { fallback: (error: unknown) => h('b', null, (error as Error).message), children: waiting })
  }

  return jsx('div', { children: Array.from({ length: places }, place) })
}

const cases = [1, 2, 3].flatMap((places) => ['mounted', 'hydrated'].flatMap((how) => [true, false].map((isCaught) => ({ places, how, isCaught }))))

it.each(cases)('$places places, $how, with a boundary: $isCaught: is loaded once', async ({ places, how, isCaught }) => {
  let calls = 0
  // A load without end stops at 50.
  const Page = lazy(async (): Promise<{ default: ComponentFn }> => {
    if (++calls > 50) return new Promise(() => {})
    throw new Error(`offline ${calls}`)
  })
  if (how === 'hydrated') {
    box.innerHTML = await renderToString(tree(lazy(async () => ({ default: Loaded })), places, isCaught))
    expect(texts('p')).toHaveLength(places)
    unmount = hydrateRoot(box, tree(Page, places, isCaught))
  } else unmount = mount(tree(Page, places, isCaught), box)
  await wait(30)
  expect(calls).toBe(1)
  expect(texts('b')).toEqual(Array.from({ length: isCaught ? places : 0 }, () => 'offline 1'))
  expect(texts('i, p')).toEqual([])
})
