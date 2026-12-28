import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import '@pyreon/runtime-dom/sanitizer'
import { renderToString } from '@pyreon/runtime-server'
import { signal } from '@pyreon/reactivity'
import { CAMEL_CASE_SPELLING, HTML_ATTRIBUTES } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { filterProps } from '../forward'
import { styled } from '../styled'

const camelCase: Partial<Record<string, string>> = CAMEL_CASE_SPELLING

/** The props out of `keys` that a DOM element with this tag does not get. */
function dropped(tag: string, keys: Iterable<string>): string[] {
  return [...keys].filter((key) => !Object.hasOwn(filterProps({ [key]: 'x' }, tag), key))
}

describe('a styled element takes the attributes of the plain element (#5395)', () => {
  // `as` on <link> is the styler's own `as` prop.
  const byElement = Object.entries(HTML_ATTRIBUTES).map(([tag, names]) => [tag === '*' ? 'div' : tag, names.filter((name) => name !== 'as')] as const)

  it.each(byElement)('<%s>: every attribute of the HTML standard', (tag, names) => {
    expect(dropped(tag, names)).toEqual([])
  })

  it.each(byElement)('<%s>: the camelCase spelling of the JSX types', (tag, names) => {
    expect(dropped(tag, names.flatMap((name) => camelCase[name] ?? []))).toEqual([])
  })

  it('event handlers, including the ones only some elements fire', () => {
    expect(dropped('dialog', ['onClick', 'onClose', 'onCancel', 'onToggle', 'onReset', 'onDblClick', 'onMyEvent'])).toEqual([])
  })

  it('a custom element gets the names that belong to single elements', () => {
    expect(dropped('my-chart', ['label', 'data', 'color', 'kind'])).toEqual([])
  })
})

describe('styling props stay out of the DOM', () => {
  it('names that are attributes of another element', () => {
    const styling = ['color', 'data', 'kind', 'label', 'content', 'command', 'switch', 'alpha', 'property', 'colorspace']

    expect(dropped('div', styling)).toEqual(styling)
  })

  it('SVG names without a dash, unknown names, and names that only start like an event', () => {
    const styling = ['fill', 'display', 'direction', 'opacity', 'x', 'primary', 'once', 'on', 'online', 'constructor', 'toString']

    expect(dropped('div', styling)).toEqual(styling)
  })

  it("`$` props, children and a component's own callbacks", () => {
    expect(Object.keys(filterProps({ $size: 1, format: () => 'x', innerRef: () => {}, children: 'x', id: 'a' }, 'div'))).toEqual(['id'])
  })

  it('without a tag, the names that belong to some elements are dropped', () => {
    expect(Object.keys(filterProps({ label: 'a', color: 'b', tabindex: 0, popover: 'auto' }))).toEqual(['tabindex', 'popover'])
  })
})

describe('in the DOM', () => {
  const root = document.createElement('div')
  let unmount: (() => void) | undefined

  afterEach(() => {
    unmount?.()
    root.remove()
  })

  it('keeps a live attribute live, and follows `as`', () => {
    const target = signal('menu')
    const Button = styled('div')`
      color: red;
    `

    document.body.append(root)
    unmount = mount(h(Button, { as: 'button', get popovertarget() { return target() }, label: 'x' } as never), root)
    const button = root.querySelector('button')

    expect(button?.getAttribute('popovertarget')).toBe('menu')
    expect(button?.hasAttribute('label')).toBe(false)
    target.set('other')
    expect(button?.getAttribute('popovertarget')).toBe('other')
  })

  it('innerHTML is sanitized as on the plain element, and refused on the server', async () => {
    const html = '<b>ok</b><img src="x" onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">link</a>'
    const Box = styled('div')`
      color: red;
    `

    document.body.append(root)
    unmount = mount([h('div', { innerHTML: html }), h(Box, { innerHTML: html } as never)], root)
    const [plain, box] = root.children

    expect(box?.innerHTML).toBe(plain?.innerHTML)
    expect(box?.innerHTML).toContain('<b>ok</b>')
    expect(box?.innerHTML).not.toMatch(/onerror|<script|javascript:/)
    await expect(renderToString(h(Box, { innerHTML: html } as never))).rejects.toThrow('cannot be sanitized during SSR')
  })
})
