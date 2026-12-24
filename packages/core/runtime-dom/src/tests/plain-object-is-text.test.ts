/**
 * A plain object is text on every render path, whatever its keys are: only JSX
 * and `h()` create a VNode. `child-text-parity.test.tsx` covers a child value in
 * every text position; this file covers the places that read a value as a tree
 * on their own: a root, a component's return value, a `<For>` row, a keyed list,
 * a transition's child. Every object here comes out of `JSON.parse`.
 */
import { For, Fragment, h, type VNode, type VNodeChild, type VNodeChildAtom } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount, onHydrationMismatch, Transition, TransitionGroup } from '../index'

const TEXT = '[object Object]'

/** What a JSON API may answer: an object with the keys of a VNode. */
const data = (key: string | number | null = null): VNodeChildAtom =>
  JSON.parse(JSON.stringify({ type: 'b', props: { id: 'i' }, children: ['x'], key }))

const strip = (html: string): string => html.replace(/<!--[^>]*-->/g, '')

function textNodes(root: Node): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)

  return nodes
}

async function streamed(vnode: VNode): Promise<string> {
  const reader = renderToStream(vnode).pipeThrough(new TextDecoderStream()).getReader()
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += value
  }
}

let host: HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  host.remove()
  vi.restoreAllMocks()
})

const Row = (props: { item: VNodeChild }): VNodeChild => props.item

/** Places that take a tree, each with the markup around the text. */
const PLACES: [name: string, make: () => VNodeChild, html: string][] = [
  ['the root', () => data(), TEXT],
  ['the child of an element', () => h('p', null, data()), `<p>${TEXT}</p>`],
  ['a child among others', () => h('p', null, 'a', data(), h('i', null, 'z')), `<p>a${TEXT}<i>z</i></p>`],
  ['a fragment child', () => h(Fragment, null, data(), h('i', null)), `${TEXT}<i></i>`],
  ['what a component returns', () => h('p', null, h(Row, { item: data() })), `<p>${TEXT}</p>`],
  ['what a component in a component returns', () => h(() => h(Row, { item: data() }), null), TEXT],
  ['what an accessor returns', () => h('p', null, () => data(), h('i', null)), `<p>${TEXT}<i></i></p>`],
  ['a keyed list an accessor returns', () => h('p', null, () => [data(1), data(2)]), `<p>${TEXT}${TEXT}</p>`],
  // A `key` in data is data: two rows may well have the same one.
  ['rows with the same `key`', () => h('p', null, () => [data(1), data(1)]), `<p>${TEXT}${TEXT}</p>`],
  [
    'a <For> row',
    () => h('ul', null, h(For, { each: () => [1, 2], by: (n: number) => n, children: () => data() as VNode } as never)),
    `<ul>${TEXT}${TEXT}</ul>`,
  ],
  [
    'a <For> row after an element row',
    () =>
      h(
        'ul',
        null,
        h(For, {
          each: () => [1, 2, 3],
          by: (n: number) => n,
          children: (n: number) => (n === 2 ? data() : h('li', null, n)) as VNode,
        } as never),
      ),
    `<ul><li>1</li>${TEXT}<li>3</li></ul>`,
  ],
  [
    'what the component of a <For> row returns',
    () =>
      h('ul', null, h(For, { each: () => [1], by: (n: number) => n, children: () => h(Row, { item: data() }) } as never)),
    `<ul>${TEXT}</ul>`,
  ],
]

describe('a plain object with the keys of a VNode is text', () => {
  describe.each(PLACES)('%s', (_name, make, html) => {
    it('mounts as text', () => {
      const unmount = mount(make(), host)
      expect(strip(host.innerHTML)).toBe(html)
      unmount()
      expect(host.textContent).toBe('')
    })

    it('renders as text on the server, as a string and as a stream', async () => {
      expect(strip(await renderToString(make() as VNode))).toBe(html)
      expect(strip(await streamed(make() as VNode))).toBe(html)
    })

    it('hydrates that text without a mismatch, and keeps the nodes of the server', async () => {
      host.innerHTML = await renderToString(make() as VNode)
      const serverTexts = textNodes(host)
      const reports: string[] = []
      const off = onHydrationMismatch((c) => reports.push(`${c.type}: ${c.expected} vs ${c.actual}`))
      try {
        hydrateRoot(host, make() as VNode)
      } finally {
        off()
      }
      expect(strip(host.innerHTML)).toBe(html)
      expect(reports).toEqual([])
      expect(serverTexts.map((node) => host.contains(node))).toEqual(serverTexts.map(() => true))
    })
  })

  it('an accessor moving between a VNode and a plain object', () => {
    const value = signal<VNodeChildAtom>(h('b', null, 'x'))
    mount(h('p', null, () => value()), host)
    expect(strip(host.innerHTML)).toBe('<p><b>x</b></p>')
    value.set(data())
    expect(strip(host.innerHTML)).toBe(`<p>${TEXT}</p>`)
    value.set(h('b', null, 'y'))
    expect(strip(host.innerHTML)).toBe('<p><b>y</b></p>')
  })

  it("a <Transition>'s child", () => {
    mount(h(Transition, { show: () => true }, data()), host)
    expect(strip(host.innerHTML)).toBe(TEXT)
  })

  it("a <TransitionGroup>'s row", () => {
    mount(
      h(TransitionGroup, {
        items: () => [1],
        keyFn: (n: unknown) => n as number,
        render: () => data() as VNode,
      }),
      host,
    )
    expect(host.querySelector('b')).toBeNull()
    expect(host.textContent).toBe(TEXT)
  })
})

describe('what h() created stays a VNode', () => {
  it('through a spread', () => {
    const vnode = h('b', { id: 'a' }, 'x')
    mount({ ...vnode, props: { ...vnode.props, class: 'c' } }, host)
    expect(host.innerHTML).toBe('<b id="a" class="c">x</b>')
  })

  it('through a structure a signal holds', () => {
    const rows = signal([{ icon: h('b', null, 'x') }])
    mount(h('p', null, () => rows().map((r) => r.icon)), host)
    expect(strip(host.innerHTML)).toBe('<p><b>x</b></p>')
  })
})
