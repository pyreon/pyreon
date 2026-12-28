import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import '@pyreon/runtime-dom/sanitizer'
import { describe, expect, it } from 'vitest'
import { Element } from '../Element'

const mountElement = (tag: string, html: () => string | undefined, children?: string) => {
  const root = document.createElement('div')
  document.body.append(root)
  // As the compiler passes a prop that reads a signal: a getter.
  const props = Object.defineProperty({ tag, children }, 'innerHTML', { enumerable: true, configurable: true, get: html })
  const unmount = mount(h(Element, props as never), root)

  return {
    content: () => root.firstElementChild?.innerHTML,
    remove: () => {
      unmount()
      root.remove()
    },
  }
}

describe('Element with an innerHTML that changes', () => {
  it.each(['div', 'span', 'button', 'fieldset', 'legend'])('<%s>: each value is the whole content of the element', (tag) => {
    const html = signal<string | undefined>('<b>1</b>')
    const element = mountElement(tag, () => html())
    const seen = [element.content()]

    for (const next of ['<i>2</i>', undefined, '<u>3</u>']) {
      html.set(next)
      seen.push(element.content())
    }
    expect(seen).toEqual(['<b>1</b>', '<i>2</i>', '', '<u>3</u>'])
    element.remove()
  })

  it('children show until there is HTML', () => {
    const html = signal<string | undefined>(undefined)
    const element = mountElement('button', () => html(), 'Save')
    expect(element.content()).toContain('Save')

    html.set('<b>Saved</b>')
    expect(element.content()).toBe('<b>Saved</b>')
    element.remove()
  })
})
