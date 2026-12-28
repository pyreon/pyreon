/**
 * A Pyreon component that hands its child on to this layer's own components. The
 * compiler writes such a child as `_child(() => props.children)`. Code in Solid mode
 * never has one, because its JSX is not compiled by Pyreon.
 */
import { _child, type ComponentFn, h, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, expect, it } from 'vitest'
import { createSignal, For, Index, Show } from '../index'

let end = (): void => {}
afterEach(() => end())

function page(content: VNodeChild): HTMLElement {
  const root = document.createElement('div')
  end = mount(content, root)

  return root
}

const text = (root: HTMLElement): string => root.innerHTML.replace(/<!--[\s\S]*?-->/g, '')
/** `<List>{…}</List>` around a component of the layer, with `children` as its only child. */
const handedOn = (to: unknown, props: Record<string, unknown>, children: unknown): VNodeChild => h(to as ComponentFn, props, _child(() => children) as VNodeChild)

it('<For> and <Index> give a row its item and its place', () => {
  const [names, setNames] = createSignal(['Ada', 'Bo'])
  let root = page(handedOn(For, { each: names }, (name: string, at: () => number) => h('li', null, () => `${at()} ${name}`)))
  expect(text(root)).toBe('<li>0 Ada</li><li>1 Bo</li>')
  setNames(['Bo', 'Ada'])
  expect(text(root)).toBe('<li>0 Bo</li><li>1 Ada</li>')
  end()

  root = page(handedOn(Index, { each: names }, (name: () => string, at: number) => h('li', null, () => `${at} ${name()}`)))
  expect(text(root)).toBe('<li>0 Bo</li><li>1 Ada</li>')
  setNames(['Cy', 'Ada'])
  expect(text(root)).toBe('<li>0 Cy</li><li>1 Ada</li>')
})

it('<Show> follows a child it only shows', () => {
  const [name, setName] = createSignal('Ada')
  const root = page(handedOn(Show, { when: true }, () => name()))
  expect(text(root)).toBe('Ada')
  setName('Bo')
  expect(text(root)).toBe('Bo')
})

// Solid's <Show> asks a function for its `length` to know whether it wants the value.
// The accessor has none, so there the function is handed on with the prop.
it('<Show> gives a function its value when it is handed on with the prop `children`', () => {
  const greet = (name: () => string): VNodeChild => h('b', null, () => name?.() ?? 'nobody')
  const root = page(h(Show as unknown as ComponentFn, { when: 'Ada', children: greet }))
  expect(text(root)).toBe('<b>Ada</b>')
  end()
  expect(text(page(handedOn(Show, { when: 'Ada' }, greet)))).toBe('<b>nobody</b>')
})
