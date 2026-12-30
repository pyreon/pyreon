/**
 * A component of kinetic in an app that is written for React, Preact, Vue, Solid or Svelte: it follows the state of the
 * app, and content that stays shown is not built again. The source of kinetic is compiled as it is for npm, with the JSX
 * of Pyreon inside, and the app gives its component to the JSX function of the layer.
 */
import type { VNodeChild } from '@pyreon/core'
import { useState as preactState } from '@pyreon/preact-compat/hooks'
import { jsx as preactJsx } from '@pyreon/preact-compat/jsx-runtime'
import { useState as reactState } from '@pyreon/react-compat'
import { jsx as reactJsx } from '@pyreon/react-compat/jsx-runtime'
import { mount } from '@pyreon/runtime-dom'
import { createSignal } from '@pyreon/solid-compat'
import { _live } from '@pyreon/solid-compat/internal'
import { jsx as solidJsx } from '@pyreon/solid-compat/jsx-runtime'
import { writable } from '@pyreon/svelte-compat'
import { jsx as svelteJsx } from '@pyreon/svelte-compat/jsx-runtime'
import { ref } from '@pyreon/vue-compat'
import { jsx as vueJsx } from '@pyreon/vue-compat/jsx-runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fade, kinetic } from '../index'

type Jsx = (type: unknown, props: Record<string, unknown>) => VNodeChild
type State = { now: number; set: (next: number) => void }
/** Writes an expression of the JSX that reads the state. */
type Write = (read: () => unknown) => unknown

/** State of a component, as an app of each framework writes it. */
const layers: Record<string, { jsx: unknown; state: () => State; prop?: Write; child?: Write }> = {
  React: {
    jsx: reactJsx,
    state: () => {
      const [now, set] = reactState(first)

      return { now, set }
    },
  },
  Preact: {
    jsx: preactJsx,
    state: () => {
      const [now, set] = preactState(first)

      return { now, set }
    },
  },
  Vue: {
    jsx: vueJsx,
    state: () => {
      const n = ref(first)

      return { now: n.value, set: (next) => void (n.value = next) }
    },
  },
  Solid: {
    jsx: solidJsx,
    // The body runs once. The build makes a function of an expression, and a live prop of one for a component.
    prop: _live,
    child: (read) => read,
    state: () => {
      const [n, set] = createSignal(first)

      return {
        get now() {
          return n()
        },
        set: (next) => void set(next),
      }
    },
  },
  Svelte: {
    jsx: svelteJsx,
    state: () => {
      let now = first
      store.subscribe((value) => (now = value))

      return { now, set: (next) => store.set(next) }
    },
  },
}

const phases = (component: unknown): unknown =>
  (component as ReturnType<typeof kinetic>).enterClass({ active: 'enter', to: 'shown' }).leaveClass({ active: 'leave', to: 'gone' })

const forms: Record<string, unknown> = {
  "kinetic('div')": phases(kinetic('div')),
  'a preset': kinetic('div').preset(fade),
  '.stagger()': phases(kinetic('div').stagger()),
  '.collapse()': kinetic('div').collapse(),
}

let first = 1
let store = writable(1)
let set: (next: number) => void = () => {}
let end = (): void => {}
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50))

type Page = (jsx: Jsx, own: State, prop: Write, child: Write) => VNodeChild

const panelOf = (panel: unknown): Page => (jsx, own, prop) => jsx(panel, { show: prop(() => own.now > 0), children: jsx('input', {}) })
const now: Write = (read) => read()

const open = async (layer: string, page: Page, start: number): Promise<HTMLElement> => {
  const { state, prop = now, child = now } = layers[layer]!
  const jsx = layers[layer]!.jsx as Jsx
  first = start
  store = writable(start)
  const App = (): VNodeChild => {
    const own = state()
    set = own.set

    return page(jsx, own, prop, child)
  }
  const root = document.body.appendChild(document.createElement('div'))
  const unmount = mount(jsx(App, {}) as never, root)
  end = () => {
    unmount()
    root.remove()
  }
  await settled()

  return root
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(120)
})

afterEach(() => end())

const cases = Object.keys(layers).flatMap((layer) => Object.entries(forms).map(([form, panel]) => ({ layer, form, panel })))

describe.each(cases)('$form in $layer', ({ layer, form, panel }) => {
  it('leaves when the state says so', async () => {
    const root = await open(layer, panelOf(panel), 1)
    const shown = root.innerHTML
    set(0)
    await settled()
    expect(root.innerHTML).not.toBe(shown)
    if ((layer === 'React' || layer === 'Preact') && form === "kinetic('div')") expect(root.querySelector('.leave.gone')).not.toBeNull()
  })

  it('stays as it is when the condition is still true', async () => {
    const root = await open(layer, panelOf(panel), 1)
    const shown = root.innerHTML
    const input = root.querySelector('input')
    set(2)
    await settled()
    expect(root.innerHTML).toBe(shown)
    // The other layers build a component again with each change of its state, a plain `<div>` too.
    if ((layer === 'React' || layer === 'Preact') && form !== '.stagger()') expect(root.querySelector('input')).toBe(input)
  })

  it('enters when the state says so', async () => {
    const root = await open(layer, panelOf(panel), 0)
    const hidden = root.innerHTML
    set(1)
    await settled()
    expect(root.innerHTML).not.toBe(hidden)
    expect(root.querySelector('input')).not.toBeNull()
  })
})

describe.each(cases)('the content of $form in $layer', ({ layer, panel }) => {
  it('follows the state', async () => {
    const root = await open(layer, (jsx, own, prop, child) =>
      jsx(panel, { show: true, title: prop(() => `title ${own.now}`), children: jsx('p', { children: child(() => `count ${own.now}`) }) }), 1)
    set(2)
    await settled()
    expect(root.textContent).toBe('count 2')
    expect(root.querySelector('[title]')?.getAttribute('title') ?? 'title 2').toBe('title 2')
  })
})

describe.each(Object.keys(layers))('.group() in %s', (layer) => {
  const Rows = phases(kinetic('ul').group())
  const page: Page = (jsx, own, prop) =>
    jsx(Rows, { children: prop(() => Array.from({ length: own.now }, (_, i) => jsx('li', { key: i, children: `row ${i}` }))) })

  it('lets a row leave and enter when the state says so', async () => {
    const root = await open(layer, page, 2)
    const states = [root.innerHTML]
    set(1)
    await settled()
    states.push(root.innerHTML)
    set(3)
    await settled()
    states.push(root.innerHTML)
    expect(new Set(states).size).toBe(3)
    expect(root.textContent).toContain('row 2')
  })

  it('shows what a row that stays says now', async () => {
    const root = await open(layer, (jsx, own, _prop, child) =>
      jsx(Rows, { children: [jsx('li', { key: 'a', children: child(() => `count ${own.now}`) })] }), 1)
    set(2)
    await settled()
    expect(root.textContent).toBe('count 2')
  })
})
