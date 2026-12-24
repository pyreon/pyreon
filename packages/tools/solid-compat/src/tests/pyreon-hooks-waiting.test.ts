/**
 * Pyreon's own hooks in a component that waits for its data, on a server and while it hydrates. Its body runs once to find the
 * request and again with the data. Only the run that is shown may leave something behind.
 */
import { onMount, onUnmount, type VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { later, serverRenderers } from '@pyreon/test-utils/server'
import { createResource, createSignal, hydrate, onMount as onMountOfSolid, Suspense } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** What the page has registered, as `useHead()` does it: in the body, until `onUnmount`. */
let entries: string[] = []
let log: string[] = []
const outside = signal(0)
let change = (): void => {}

function Page(): VNodeChild {
  const [n, setN] = createSignal(0)
  change = () => setN(n() + 1)
  const [user] = createResource(() => later().then(() => 'Ada'))
  const entry = `title of ${user()}`
  entries.push(entry)
  onUnmount(() => {
    entries.splice(entries.indexOf(entry), 1)
  })
  onMount(() => {
    log.push('mount')

    return () => {
      log.push('mount ends')
    }
  })
  effect(() => {
    log.push(`effect ${outside()}`)
  })

  return jsx('p', { children: `${user()} ${n()}` })
}

const App = (): VNodeChild =>
  jsx('main', {
    children: [jsx(Suspense, { fallback: 'wait', children: jsx(Page, {}) }), jsx('i', { children: 'after' })],
  })

/** The page a browser has once the scripts of a stream have put its late parts in place. */
function load(html: string): HTMLElement {
  const page = document.createElement('div')
  page.innerHTML = html
  for (const late of page.querySelectorAll('template')) {
    page.querySelector(`#${late.id.replace('-t-', '-s-')}`)!.replaceWith(late.content.cloneNode(true))
    late.remove()
  }
  for (const script of page.querySelectorAll('script')) script.remove()

  return page
}

beforeEach(() => {
  entries = []
  log = []
  outside.set(0)
})

describe.each(serverRenderers(typedJsx as never))('in %s', (_name, render) => {
  it('registers once, with the data', async () => {
    const page = load(await render(App as never))
    expect(page.innerHTML.replace(/<!--.*?-->/g, '')).toBe('<main><p>Ada 0</p><i>after</i></main>')
    expect(entries).toEqual(['title of Ada'])
    expect(log).not.toContain('mount')
  })

  it('goes on from the page of the server, and ends with the component', async () => {
    const page = load(await render(App as never))
    const p = page.querySelector('p')
    entries = []
    log = []
    const stop = hydrate(() => jsx(App, {}), page)
    await wait()
    expect(page.querySelector('p')).toBe(p)
    expect(page.textContent).toBe('Ada 0after')
    expect(entries).toEqual(['title of Ada'])
    expect(log.filter((line) => line === 'mount')).toHaveLength(1)

    log = []
    outside.set(1)
    expect(log).toEqual(['effect 1'])
    change()
    await wait()
    expect(page.textContent).toBe('Ada 1after')
    expect(entries).toEqual(['title of Ada'])
    expect(log).toEqual(['effect 1', 'effect 1', 'mount ends', 'mount'])

    log = []
    stop()
    outside.set(2)
    expect(entries).toEqual([])
    expect(log).toEqual(['mount ends'])
  })

  it('leaves nothing when it goes before the data is there', async () => {
    const page = load(await render(App as never))
    entries = []
    log = []
    hydrate(() => jsx(App, {}), page)()
    await wait()
    log = []
    outside.set(1)
    expect(entries).toEqual([])
    expect(log).toEqual([])
  })
})

describe('a body that throws while it hydrates', () => {
  let fails: (user: string | undefined) => boolean

  /** Waits for its data in a boundary of its own. */
  function Fails(): VNodeChild {
    const [n, setN] = createSignal(0)
    change = () => setN(n() + 1)
    const [user] = createResource(() => later().then(() => 'Ada'))
    onMountOfSolid(() => {
      log.push('mounted')
    })
    const view = jsx(Suspense, { fallback: 'wait', children: `${user()} ${n()}` })
    if (fails(user())) throw new Error('boom')

    return jsx('p', { children: view })
  }

  const open = async (): Promise<HTMLElement> => {
    fails = () => false
    const page = load(await serverRenderers(typedJsx as never)[0]![1](Fails as never))
    expect(page.textContent).toBe('Ada 0')
    log = []

    return page
  }

  beforeEach(() => {
    spyOnErrors()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('and waits for its data comes back when its state changes', async () => {
    const page = await open()
    fails = () => true
    const stop = hydrate(() => jsx(Fails, {}), page)
    await wait()
    fails = () => false
    change()
    await wait()
    expect(page.textContent).toContain('Ada 1')
    stop()
  })

  it('once its data is there is not mounted', async () => {
    const page = await open()
    fails = (user) => user !== undefined
    const stop = hydrate(() => jsx(Fails, {}), page)
    await wait()
    expect(console.error).toHaveBeenCalled()
    expect(log).toEqual([])
    stop()
  })
})
