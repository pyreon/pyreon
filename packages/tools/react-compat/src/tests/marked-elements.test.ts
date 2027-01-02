/**
 * The renderers know an element by its mark and show every other object as text. So each place of this layer that makes an
 * element has to make a marked one: without the mark these pages show "[object Object]".
 */
import { h, nativeCompat, type Props, type VNodeChild } from '@pyreon/core'
import { mount, Transition } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRoot } from '../dom'
import { useState } from '../index'
import { jsx } from '../jsx-runtime'

let host: HTMLElement
const shown = (html = host.innerHTML): string => html.replace(/<!--[^>]*-->/g, '')

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  host.remove()
})

describe('an element is shown as an element', () => {
  it('one made of a component', async () => {
    const Name = (): VNodeChild => 'Ada'
    const page = (): VNodeChild => h('p', null, jsx(Name, {}))
    const stop = mount(page(), host)
    expect(shown()).toBe('<p>Ada</p>')
    expect(shown(await renderToString(page() as never))).toBe('<p>Ada</p>')
    stop()
  })

  it('one made of a tag or a Fragment', async () => {
    const page = (): VNodeChild => h('p', null, jsx('b', { children: ['x', jsx('i', {})] }))
    const stop = mount(page(), host)
    expect(shown()).toBe('<p><b>x<i></i></b></p>')
    expect(shown(await renderToString(page() as never))).toBe('<p><b>x<i></i></b></p>')
    stop()
  })

  it('the root of the page', () => {
    createRoot(host).render(jsx('b', { children: 'x' }))
    expect(shown()).toBe('<b>x</b>')
  })

  it('without a class it has no such attribute, on a page and on a server', async () => {
    let change!: (name: unknown) => void
    const Page = (): VNodeChild => {
      const [name, setName] = useState<unknown>(undefined)
      change = setName

      return jsx('p', { className: name, children: jsx('i', name == null ? {} : { class: name }) })
    }
    expect(shown(await renderToString(jsx(Page, {}) as never))).toBe('<p><i></i></p>')
    const stop = mount(jsx(Page, {}), host)
    expect(shown()).toBe('<p><i></i></p>')
    for (const [name, page] of [
      ['a', '<p class="a"><i class="a"></i></p>'],
      [null, '<p><i></i></p>'],
      ['', '<p class=""><i class=""></i></p>'],
      [undefined, '<p><i></i></p>'],
    ]) {
      change(name)
      await new Promise<void>((r) => setTimeout(r))
      expect(shown()).toBe(page)
    }
    stop()
  })

  it('the children that a Pyreon component gets, before and after a state change', async () => {
    let change!: (n: number) => void
    const Frame = nativeCompat((props: Props & { children?: VNodeChild }) => h('section', null, props.children))
    const Page = (): VNodeChild => {
      const [n, setN] = useState(0)
      change = setN

      return jsx(Frame, { children: jsx('b', { children: n }) })
    }
    const stop = mount(jsx(Page, {}), host)
    expect(shown()).toBe('<section><b>0</b></section>')
    const b = host.querySelector('b')
    change(1)
    await new Promise<void>((r) => setTimeout(r))
    expect(shown()).toBe('<section><b>1</b></section>')
    expect(host.querySelector('b')).toBe(b)
    expect(shown(await renderToString(jsx(Page, {}) as never))).toBe('<section><b>0</b></section>')
    stop()
  })

  it('the child of a Transition, and it stays the same element', async () => {
    let change!: (n: number) => void
    const Page = (): VNodeChild => {
      const [n, setN] = useState(0)
      change = setN

      return jsx(Transition, { show: true, name: 'fade', children: jsx('b', { children: n }) })
    }
    const stop = mount(jsx(Page, {}), host)
    const b = host.querySelector('b')
    expect(shown()).toBe('<b>0</b>')
    change(1)
    await new Promise<void>((r) => setTimeout(r))
    expect(shown()).toBe('<b>1</b>')
    expect(host.querySelector('b')).toBe(b)
    stop()
  })
})
