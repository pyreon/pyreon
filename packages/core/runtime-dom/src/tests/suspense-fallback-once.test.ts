/** A fallback that loads something itself is built once, and is content of the boundary around, wherever the lazy child stands. */
import { type ComponentFn, ErrorBoundary, h, lazy, onMount, onUnmount, Suspense, type VNodeChild } from '@pyreon/core'
import { mount } from '../index'

const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 5))

let log: string[]
let el: HTMLElement
let stop: () => void

/** Something that writes down when it is there. */
const part =
  (name: string): ComponentFn =>
  () => {
    log.push(`${name} set up`)
    onMount(() => void log.push(`${name} mounted`))
    onUnmount(() => log.push(`${name} unmounted`))

    return h('b', null, name)
  }

/** A part whose code, or whose data, comes when the test says so. */
function late(name: string, kind = 'lazy') {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const Loaded = part(name)
  const Part =
    kind === 'lazy'
      ? (lazy(() => promise.then(() => ({ default: Loaded }))) as ComponentFn)
      : ((async () => {
          await promise

          return h(Loaded, null)
        }) as unknown as ComponentFn)

  return { Part, arrive: () => (resolve(), settle()), fail: () => (reject(new Error(name)), settle()) }
}

async function open(page: VNodeChild): Promise<void> {
  log = []
  el = document.body.appendChild(document.createElement('div'))
  stop = mount(h('main', null, page), el)
  await settle()
}

afterEach(() => {
  stop()
  el.remove()
})

/** The lazy is the child of `<Suspense>`, or stands deeper in it. */
const PLACES: [string, (child: VNodeChild) => VNodeChild][] = [
  ['the child of <Suspense>', (child) => child],
  ['deeper in it', (child) => h('i', null, child)],
]

describe.each(PLACES)('a lazy that is %s', (_place, place) => {
  it.each(['lazy', 'async'])('a %s fallback is built once', async (kind) => {
    const content = late('content')
    const spinner = late('spinner', kind)
    await open(h(Suspense, { fallback: () => h(spinner.Part, null) }, place(h(content.Part, null))))
    await spinner.arrive()
    expect(el.textContent).toBe('spinner')
    expect(log).toEqual(['spinner set up', 'spinner mounted'])
    await content.arrive()
    expect(el.textContent).toBe('content')
    expect(log.toSorted()).toEqual(['content mounted', 'content set up', 'spinner mounted', 'spinner set up', 'spinner unmounted'])
  })

  it('content that is there before its fallback', async () => {
    const content = late('content')
    const spinner = late('spinner')
    await open(h(Suspense, { fallback: h(spinner.Part, null) }, place(h(content.Part, null))))
    await content.arrive()
    expect(el.textContent).toBe('content')
    await spinner.arrive()
    expect(el.textContent).toBe('content')
    expect(log).toEqual(['content set up', 'content mounted'])
  })

  it('a fallback that loads is content of the boundary around', async () => {
    const content = late('content')
    const spinner = late('spinner')
    await open(h(Suspense, { fallback: h(part('outer'), null) }, h('p', null, h(Suspense, { fallback: h(spinner.Part, null) }, place(h(content.Part, null))))))
    expect(el.textContent).toBe('outer')
    await spinner.arrive()
    expect(el.textContent).toBe('spinner')
    await content.arrive()
    expect(el.textContent).toBe('content')
    expect(log.filter((line) => line.endsWith('set up'))).toEqual(['outer set up', 'spinner set up', 'content set up'])
  })

  it('a fallback whose code does not load is a failure of the page around', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const content = late('content')
    const spinner = late('spinner')
    await open(h(ErrorBoundary, { fallback: (error: Error) => `no ${error.message}` } as never, h(Suspense, { fallback: h(spinner.Part, null) }, place(h(content.Part, null)))))
    await spinner.fail()
    expect(el.textContent).toBe('no spinner')
    vi.restoreAllMocks()
  })
})
