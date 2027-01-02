/** @jsxImportSource @pyreon/solid-compat */
/** A `lazy()` whose chunk did not load is loaded again on its next use, as in Solid. */
import type { ComponentFn } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { createSignal, ErrorBoundary as Boundary, lazy, Suspense as Waiting } from '../index'

/** `jsx()` takes a component with untyped props. */
const ErrorBoundary = Boundary as unknown as ComponentFn
const Suspense = Waiting as unknown as ComponentFn

const later = (ms = 5) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const Quote = () => {
  const [text] = createSignal('loaded')

  return <p>{text()}</p>
}

/** A lazy component whose first `failures` loads fail. */
function flaky(failures = 1) {
  const load = vi.fn(async () => {
    await later(1)
    if (load.mock.calls.length <= failures) throw new Error('offline')

    return { default: Quote as ComponentFn }
  })

  return { load, Quote: lazy(load) }
}

const page = (Lazy: ComponentFn) =>
  <ErrorBoundary fallback={(error: Error) => <b>{error.message}</b>}><Suspense fallback={<i>wait</i>}><Lazy /></Suspense></ErrorBoundary>

/** Mounts the page, waits for the load, and says what it shows. */
async function shown(Lazy: ComponentFn) {
  const host = document.createElement('div')
  const remove = mount(page(Lazy), host)
  await later(10)
  const text = host.textContent
  remove()

  return text
}

it('a lazy component gets its children live, as a component that is there from the start', async () => {
  const [open, setOpen] = createSignal(true)
  const Box = (props: { children?: unknown }) => <p title={typeof props.children}>{props.children as string}</p>
  const Lazy = lazy(async () => ({ default: Box as ComponentFn }))
  const host = document.createElement('div')
  const remove = mount(<Lazy>{open() ? 'open' : 'closed'}</Lazy>, host)
  await later()
  const seen = [host.innerHTML.replaceAll(/<!--.*?-->/g, '')]
  setOpen(false)
  seen.push(host.innerHTML.replaceAll(/<!--.*?-->/g, ''))
  remove()
  expect(seen).toEqual(['<p title="string">open</p>', '<p title="string">closed</p>'])
})

describe('a lazy component whose chunk did not load', () => {
  beforeEach(() => void spyOnErrors())
  afterEach(() => void vi.restoreAllMocks())

  it('is loaded again by the next request', async () => {
    const { load, Quote: Lazy } = flaky()

    await expect(renderToString(<Lazy />)).rejects.toThrow('offline')
    expect(await renderToString(<Lazy />)).toContain('<p>loaded</p>')
    expect(await renderToString(<Lazy />)).toContain('<p>loaded</p>')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('is loaded again by the next mount in a browser', async () => {
    const { load, Quote: Lazy } = flaky(2)

    expect(await shown(Lazy)).toBe('offline')
    expect(await shown(Lazy)).toBe('offline')
    expect(await shown(Lazy)).toBe('loaded')
    expect(await shown(Lazy)).toBe('loaded')
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('is loaded once for all places that wait for it', async () => {
    const { load, Quote: Lazy } = flaky()
    const bare = <ErrorBoundary fallback={() => 'failed'}><Lazy /></ErrorBoundary>
    const host = document.createElement('div')
    const remove = mount(<div>{page(Lazy)}{bare}</div>, host)
    await later(10)

    expect(host.textContent).toBe('offlinefailed')
    expect(load).toHaveBeenCalledTimes(1)
    remove()
  })
})

describe('a lazy component', () => {
  it('has its own signals once it is loaded, as any component', async () => {
    const Counter = () => {
      const [n, setN] = createSignal(0)

      return <button type="button" onClick={() => setN(n() + 1)}>{n()}</button>
    }
    const host = document.createElement('div')
    document.body.append(host)
    const remove = mount(page(lazy(async () => ({ default: Counter as ComponentFn }))), host)
    await later()
    host.querySelector('button')?.click()
    await later()

    expect(host.textContent).toBe('1')
    remove()
    host.remove()
  })

  it('is what the renderers find in its element: a server waits for it, `<Suspense>` too', () => {
    const { Quote: Lazy } = flaky(0)

    expect((<Lazy />).type).toBe(Lazy)
  })
})

describe('preload() of a lazy component', () => {
  it('gives the module, and loads it once', async () => {
    const { load, Quote: Lazy } = flaky(0)

    expect(await Lazy.preload()).toEqual({ default: Quote })
    expect(await Lazy.preload()).toEqual({ default: Quote })
    expect(await shown(Lazy)).toBe('loaded')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('rejects when the chunk does not load, and tries again after the page has shown that', async () => {
    const { Quote: Lazy } = flaky()

    await expect(Lazy.preload()).rejects.toThrow('offline')
    expect(await shown(Lazy)).toBe('offline')
    expect(await Lazy.preload()).toEqual({ default: Quote })
    expect(await shown(Lazy)).toBe('loaded')
  })

  it('leaves a failure to the page when nobody waits for the promise', async () => {
    const { Quote: Lazy } = flaky()
    // An unhandled rejection fails the run.
    void Lazy.preload()
    await later(10)

    expect(await shown(Lazy)).toBe('offline')
  })

  it('rejects when the loader itself throws', async () => {
    const Lazy = lazy(() => {
      throw new Error('no loader')
    })

    await expect(Lazy.preload()).rejects.toThrow('no loader')
  })
})
