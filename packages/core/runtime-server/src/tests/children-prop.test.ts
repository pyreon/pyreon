/**
 * `children` in the props of an element is not an attribute (#5535). `h()` takes
 * the content from its arguments, so `h('button', props, props.children)` left
 * the `children` of the component in the element's props, and the server wrote
 * them a second time: `<button children="Save">Save</button>`.
 */
import { h, type VNode } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import { renderToStream, renderToString } from '../index'

const streamed = (node: VNode): Promise<string> => new Response(renderToStream(node)).text()

const Button = (props: { class?: string; children?: unknown }) =>
  h('button', props as never, props.children as never)

const FORMS: [name: string, node: () => VNode, html: string][] = [
  [
    'the props of a component, text',
    () => h(Button, { class: 'mine' }, 'Save'),
    '<button class="mine">Save</button>',
  ],
  [
    'the props of a component, an element',
    () => h(Button, { class: 'mine' }, h('i', null, 'k')),
    '<button class="mine"><i>k</i></button>',
  ],
  [
    'a getter',
    () =>
      h(
        'b',
        {
          get children() {
            return 'x'
          },
          id: 'i',
        },
        'x',
      ),
    '<b id="i">x</b>',
  ],
  ['a function', () => h('b', { children: () => 'x' }, 'x'), '<b>x</b>'],
  ['a boolean', () => h('b', { children: true }, 'x'), '<b>x</b>'],
  ['a list', () => h('b', { children: ['a', 'b'] }, 'a', 'b'), '<b>ab</b>'],
  ['a custom element', () => h('my-card', { children: 'x' }, 'x'), '<my-card>x</my-card>'],
  [
    'an SVG element',
    () => h('svg', null, h('g', { children: 'x' } as never)),
    '<svg><g></g></svg>',
  ],
  ['a void element', () => h('input', { children: 'x' } as never), '<input />'],
  [
    'an option',
    () => h('select', { value: 'a' }, h('option', { value: 'a', children: 'A' }, 'A')),
    '<select><option value="a" selected>A</option></select>',
  ],
]

describe('children in the props of an element (#5535)', () => {
  it.each(FORMS)('%s', async (_name, node, html) => {
    expect(await renderToString(node())).toBe(html)
    expect(await streamed(node())).toBe(html)
  })

  it('a function is not called for it', async () => {
    let calls = 0
    await renderToString(
      h(
        'b',
        {
          children: () => {
            calls++
            return 'x'
          },
        },
        'x',
      ),
    )
    expect(calls).toBe(0)
  })
})
