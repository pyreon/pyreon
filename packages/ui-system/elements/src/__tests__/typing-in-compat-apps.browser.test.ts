/** A controlled field in one of our components, in an app for React or Preact: each key renders the app, and the next key still arrives. */
import type { VNodeChild } from '@pyreon/core'
import { query } from '@pyreon/test-utils'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { Element, List, Overlay, Text } from '../index'

type Props = Record<string, unknown>

interface Layer {
  jsx: (type: unknown, props: Props) => VNodeChild
  useState: (first: string) => [string, (next: string) => void]
}

/** The layer that is loaded last is the one that the framework asks. So each is loaded in front of its tests. */
const layers: [string, () => Promise<unknown>][] = [
  ['React', async () => ({ ...(await import('@pyreon/react-compat')), ...(await import('@pyreon/react-compat/jsx-runtime')) })],
  ['Preact', async () => ({ ...(await import('@pyreon/preact-compat/hooks')), ...(await import('@pyreon/preact-compat/jsx-runtime')) })],
]

let end = (): void => {}
afterEach(() => end())

describe.each(layers)('typing in a %s app', (_, load) => {
  let layer: Layer
  beforeAll(async () => {
    layer = (await load()) as Layer
  })
  const jsx: Layer['jsx'] = (type, props) => layer.jsx(type, props)

  it.each<[string, (field: VNodeChild, text: string) => VNodeChild]>([
    ['Element', (field, text) => jsx(Element, { title: text, children: field })],
    ['Element with a counter behind it', (field, text) => jsx(Element, { afterContent: `${text.length}`, children: field })],
    ['Text', (field, text) => jsx(Text, { title: text, children: field })],
    ['List', (field, text) => jsx(List, { wrapComponent: 'li', wrapProps: () => ({ title: text }), children: field })],
    ['Overlay that is open', (field, text) =>
      jsx(Overlay, {
        isOpen: true,
        closeOn: 'manual',
        trigger: jsx('button', { children: text }),
        children: (p: Props) => jsx('div', { ref: p.ref, children: field }),
      })],
  ])('goes on in the middle of the text: %s', async (_name, view) => {
    const App = () => {
      const [text, setText] = layer.useState('ad')
      const onInput = (e: Event) => setText((e.target as HTMLInputElement).value)

      return view(jsx('input', { value: text, onInput }), text)
    }
    end = mountInBrowser(jsx(App, {}) as never).unmount
    const field = query<HTMLInputElement>(document, 'input')
    field.focus()
    field.setSelectionRange(1, 1)
    await userEvent.keyboard('bc')
    expect(field.isConnected).toBe(true)
    expect(document.activeElement).toBe(field)
    expect([field.value, field.selectionStart]).toEqual(['abcd', 3])
  })
})
