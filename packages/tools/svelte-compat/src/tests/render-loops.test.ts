/**
 * An element ref that writes a store the component shows re-rendered it
 * without end, the Svelte form of #5447. Svelte's `bind:this` gives the element
 * once and `null` when it goes, as the ref does here.
 */
import type { VNodeChild } from '@pyreon/core'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { renderCounter, settle } from '@pyreon/test-utils/render-counter'
import { get, mount, unmount, writable } from '../index'
import { jsx } from '../jsx-runtime'

const renders = renderCounter()
let el: HTMLElement

const mounted = async (component: () => VNodeChild) => {
  const app = mount(component, { target: el })
  await settle()

  return () => unmount(app as Record<symbol, unknown>)
}

const hydrated = async (component: () => VNodeChild) => {
  el.innerHTML = await renderToString(jsx(component, {}))
  await settle()
  renders.reset()
  const stop = hydrateRoot(el, jsx(component, {}))
  await settle()

  return stop
}

beforeEach(() => {
  renders.reset()
  el = document.createElement('div')
  document.body.append(el)
})

afterEach(() => el.remove())

describe.each([
  ['mounted', mounted],
  ['hydrated', hydrated],
])('an element ref that writes a store, %s', (_name, start) => {
  it('renders once more, with the element', async () => {
    const box = writable<Element | null>(null)
    const seen: (Element | null)[] = []
    const stopSeeing = box.subscribe((node) => seen.push(node))
    const stop = await start(() => {
      renders.hit()
      let node: Element | null = null
      box.subscribe((next) => {
        node = next
      })

      return jsx('p', {
        ref: (next: Element | null) => box.set(next),
        children: node ? 'has it' : 'none',
      })
    })
    expect(renders.count()).toBe(2)
    expect(el.textContent).toBe('has it')
    expect(seen.at(-1)).toBe(el.querySelector('p'))
    stop()
    await settle()
    expect(seen.at(-1)).toBeNull()
    stopSeeing()
  })

  it('renders once for another change, and has the new element after it', async () => {
    const box = writable<Element | null>(null)
    const n = writable(0)
    await start(() => {
      renders.hit()
      let node: Element | null = null
      let count = 0
      box.subscribe((next) => {
        node = next
      })
      n.subscribe((next) => {
        count = next
      })

      return jsx('p', { ref: box.set, children: `${node ? 'has it' : 'none'} ${count}` })
    })
    n.set(1)
    await settle()
    expect(el.textContent).toBe('has it 1')
    expect(get(box)).toBe(el.querySelector('p'))
    expect(renders.count()).toBe(3)
  })
})
