/**
 * A function without parameters among the children, in an app that is written for React, Preact, Vue, Solid or Svelte. It can
 * be a component of the app with the hooks of its framework, or a value to follow, which the compiler makes of a condition
 * in a package that is written for Pyreon.
 */
import { h, type VNodeChild } from '@pyreon/core'
import { _childInLayer } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { query } from '@pyreon/test-utils'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { compile, type Scope } from './_compiled-app'

/** The state `a` of a component, as an app of the framework writes it. `change` gives it another value. */
interface Layer {
  /** Makes an element, as the JSX of the app does. */
  jsx: (type: string, props: Record<string, unknown>) => VNodeChild
  state: () => VNodeChild
  change: (next: string) => void
}

/** The layer that is loaded last is the one that the framework asks. So each is loaded in front of its tests. */
const LAYERS: Record<string, () => Promise<Layer>> = {
  React: async () => {
    const { useState } = await import('@pyreon/react-compat')
    const { jsx } = await import('@pyreon/react-compat/jsx-runtime')

    return withSetter(jsx, () => useState('a'))
  },
  Preact: async () => {
    const { useState } = await import('@pyreon/preact-compat/hooks')
    const { jsx } = await import('@pyreon/preact-compat/jsx-runtime')

    return withSetter(jsx, () => useState('a'))
  },
  Vue: async () => {
    const { ref } = await import('@pyreon/vue-compat')
    const { jsx } = await import('@pyreon/vue-compat/jsx-runtime')

    return withSetter(jsx, () => {
      const state = ref('a')

      return [state.value, (next) => (state.value = next)]
    })
  },
  Solid: async () => {
    const { createSignal } = await import('@pyreon/solid-compat')
    const { jsx } = await import('@pyreon/solid-compat/jsx-runtime')

    return withSetter(jsx, () => {
      const [state, set] = createSignal('a')

      // What the build makes of `{state()}`.
      return [() => state(), set]
    })
  },
}

/** `Component` of the frameworks whose components can be classes, and what these tests use of it. */
const CLASSES: Record<string, () => Promise<unknown>> = {
  React: async () => (await import('@pyreon/react-compat')).Component,
  Preact: async () => (await import('@pyreon/preact-compat')).Component,
}

interface ClassBody {
  props: Record<string, unknown>
  setState: (next: { text: string }) => void
}

function withSetter(jsx: Layer['jsx'], use: () => readonly [VNodeChild, (next: string) => unknown]): Layer {
  let last: ((next: string) => unknown) | undefined

  return {
    jsx,
    state: () => {
      const [now, set] = use()
      last = set

      return now
    },
    change: (next) => last?.(next),
  }
}

const stops: (() => void)[] = []
let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  // Development builds warn about a second layer on the page.
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  errors = vi.spyOn(console, 'error')
})

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const html = (root: Element) => root.innerHTML.replace(/<!--.*?-->/g, '')
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

const show = async (source: string, scope: Scope): Promise<HTMLElement> => {
  const root = document.body.appendChild(document.createElement('div'))
  stops.push(mount(h(compile(`const App = () => ${source}`, scope, 'client'), null), root))
  await settled()

  return root
}

/** Where a component without parameters can stand, and the page for it when it shows `value`. */
const PLACES: [source: string, page: (value: string) => string][] = [
  ['<List>{Panel}</List>', (value) => `<b>${value}</b>`],
  ['<List itemProps={{ at: 1 }}>{[Panel]}</List>', (value) => `<b>${value}</b>`],
  ['<List wrapComponent="li"><i/>{Panel}</List>', (value) => `<li><i></i></li><li><b>${value}</b></li>`],
  ['<Util className="hot">{Panel}</Util>', (value) => `<b class="hot">${value}</b>`],
]

describe.each(Object.entries(LAYERS))('in an app of %s', (name, load) => {
  let layer: Layer

  beforeAll(async () => {
    layer = await load()
  })

  it.each(PLACES)('a component keeps its state: %s', async (source, page) => {
    const turn = signal(0)
    const seen: number[] = []

    const Panel = (): VNodeChild => {
      seen.push(turn())

      return layer.jsx('b', { children: layer.state() })
    }
    const root = await show(source, { Panel })
    expect(html(root)).toBe(page('a'))
    layer.change('b')
    await settled()
    expect(html(root)).toBe(page('b'))
    // A signal of Pyreon that the body reads runs it again, as a component: the state is still there. In Solid it is an
    // expression, and one that runs again starts over.
    turn.set(1)
    await settled()
    expect(seen.at(-1)).toBe(1)
    expect(html(root)).toBe(page(name === 'Solid' ? 'a' : 'b'))
    expect(html(await rendered(source, { Panel }))).toBe(page('a'))
    expect(errors).not.toHaveBeenCalled()
  })

  it.each([
    ['<List>{open() ? One : Two}</List>', (tag: string, value: string) => `<${tag}>${value}</${tag}>`],
    ['<List wrapComponent="li"><i/>{open() ? One : Two}</List>', (tag: string, value: string) => `<li><i></i></li><li><${tag}>${value}</${tag}></li>`],
    ['<Util className="hot">{open() ? One : Two}</Util>', (tag: string, value: string) => `<${tag} class="hot">${value}</${tag}>`],
  ])('two components at one place do not share their state: %s', async (source, page) => {
    const open = signal(true)
    const One = (): VNodeChild => layer.jsx('b', { children: layer.state() })
    const Two = (): VNodeChild => layer.jsx('s', { children: layer.state() })
    const root = await show(source, { open, One, Two })
    layer.change('b')
    await settled()
    expect(html(root)).toBe(page('b', 'b'))
    open.set(false)
    await settled()
    expect(html(root)).toBe(page('s', 'a'))
    layer.change('c')
    await settled()
    expect(html(root)).toBe(page('s', 'c'))
    open.set(true)
    await settled()
    expect(html(root)).toBe(page('b', 'a'))
    expect(errors).not.toHaveBeenCalled()
  })

  it('a place goes on after 1,000 other functions, when the layer has let go of its own', async () => {
    const turn = signal(0)
    const Panel = (): VNodeChild => layer.jsx('b', { children: [turn(), layer.state()] })
    const root = await show('<List>{Panel}</List>', { Panel })
    layer.change('b')
    await settled()
    for (let i = 0; i < 1001; i++) _childInLayer(new Function(`return ${i}`) as () => unknown, () => null)
    turn.set(1)
    await settled()
    expect(html(root)).toBe(name === 'Solid' ? '<b>1a</b>' : '<b>1b</b>')
    layer.change('c')
    await settled()
    expect(html(root)).toBe('<b>1c</b>')
    expect(errors).not.toHaveBeenCalled()
  })

  // The body of a component of Vue or Solid runs once, so its JSX makes no function again.
  it.runIf(['React', 'Preact'].includes(name))('a function in the JSX is a new one in each render, and what it shows keeps its state', async () => {
    const turn = signal(0)
    const Panel = (): VNodeChild => layer.jsx('b', { children: layer.state() })
    const root = await show('<List>{[turn(), () => <Util>{Panel}</Util>]}</List>', { turn, Panel })
    layer.change('b')
    await settled()
    turn.set(1)
    await settled()
    expect(html(root)).toBe('1<b>b</b>')
    expect(errors).not.toHaveBeenCalled()
  })

  describe.runIf(name in CLASSES)('a class component is made, and not called as a value', () => {
    it.each([
      ['<List itemProps={{ at: 1 }}>{Panel}</List>', '<b>a1</b>', '<b>b1</b>'],
      ['<List itemProps={{ at: 1 }}>{[Panel, Panel]}</List>', '<b>a1</b><b>a1</b>', '<b>a1</b><b>b1</b>'],
      ['<List itemProps={{ at: 1 }}><i/>{Panel}</List>', '<i></i><b>a1</b>', '<i></i><b>b1</b>'],
      ['<List wrapComponent="li"><i/>{Panel}</List>', '<li><i></i></li><li><b>a</b></li>', '<li><i></i></li><li><b>b</b></li>'],
      ['<List>{() => Panel}</List>', '<b>a</b>', '<b>b</b>'],
      ['<Util className="hot">{Panel}</Util>', '<b class="hot">a</b>', '<b class="hot">b</b>'],
    ])('%s', async (source, before, after) => {
      const Base = (await CLASSES[name]!()) as unknown as new () => ClassBody
      let last: ClassBody | undefined

      class Panel extends Base {
        state = { text: 'a' }

        render() {
          last = this

          const { at, className } = this.props

          return layer.jsx('b', { ...(className ? { className } : {}), children: [this.state.text, at] })
        }
      }
      const root = await show(source, { Panel })
      expect(html(root)).toBe(before)
      last?.setState({ text: 'b' })
      await settled()
      expect(html(root)).toBe(after)
      expect(html(await rendered(source, { Panel }))).toBe(before)
      expect(errors).not.toHaveBeenCalled()
    })
  })

  it.each([
    ['<List>{open() ? <b>yes</b> : <s>no</s>}</List>', '<b>yes</b>', '<s>no</s>'],
    ['<List itemProps={{ at: 1 }}><i/>{open() ? Row : null}</List>', '<i></i><u>1</u>', '<i></i>'],
    ['<Util className="hot">{open() ? <b>yes</b> : <s>no</s>}</Util>', '<b class="hot">yes</b>', '<s class="hot">no</s>'],
  ])('a condition follows its signal: %s', async (source, yes, no) => {
    const open = signal(true)
    const Row = (props: { at?: number }) => h('u', null, String(props.at))
    const root = await show(source, { open, Row })
    expect(html(root)).toBe(yes)
    open.set(false)
    await settled()
    expect(html(root)).toBe(no)
    open.set(true)
    await settled()
    expect(html(root)).toBe(yes)
    expect(errors).not.toHaveBeenCalled()
  })
})

it.each(['React', 'Preact'])('an element of %s in <Util> keeps its own names for props and events', async (name) => {
  const { jsx } = await LAYERS[name]!()
  const typed: string[] = []
  const field = jsx('input', { className: 'own', onChange: (event: Event) => typed.push((event.target as HTMLInputElement).value) })
  const label = jsx('label', { htmlFor: 'a', children: 'text' })
  const root = await show('<><Util className="hot">{field}</Util><Util className="hot">{label}</Util></>', { field, label })
  expect(html(root)).toBe('<input class="own hot"><label class="hot" for="a">text</label>')
  const input = query<HTMLInputElement>(root, 'input')
  input.value = 'x'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  expect(typed).toEqual(['x'])
})

/** The page of the server. */
async function rendered(source: string, scope: Scope): Promise<HTMLElement> {
  const root = document.createElement('div')
  root.innerHTML = await renderToString(h(compile(`const App = () => ${source}`, scope, 'server'), null))

  return root
}
