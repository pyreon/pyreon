/** @jsxImportSource @pyreon/core */
/** A tag name as `component` of List and Iterator makes one element per item. */
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { h } from '@pyreon/core'
import { Iterator, List } from '../index'

let end = (): void => {}
afterEach(() => end())

function html(page: VNodeChild): () => string {
  const root = document.body.appendChild(document.createElement('ul'))
  const unmount = mount(page, root)
  end = () => {
    unmount()
    root.remove()
  }

  return () => root.innerHTML.replace(/<!--.*?-->/g, '')
}

it('has the item as its content', async () => {
  expect(html(<List data={['Tea', 2]} component="li" />)()).toBe('<li>Tea</li><li>2</li>')
  end()
  expect(html(<Iterator data={['Tea', 'Coffee']} component="li" />)()).toBe('<li>Tea</li><li>Coffee</li>')
  end()
  expect(html(<List rootElement tag="ul" data={['Tea']} component="li" />)()).toMatch(/^<ul [^>]*><li>Tea<\/li><\/ul>$/)
  expect(await renderToString(<List data={['Tea', 'Coffee']} component="li" />)).toMatch(/<li>Tea<\/li>.*<li>Coffee<\/li>/)
})

it('has the props of `itemProps`, and the value under `valueName`', () => {
  expect(html(<List data={['tea']} valueName="title" component="li" itemProps={(_, { position }) => ({ class: `n${position}` })} />)()).toBe(
    '<li class="n1" title="tea"></li>',
  )
})

it('has the fields of an object as attributes, without its key', () => {
  const links = [
    { key: 'a', href: '/a', children: 'A' },
    { key: 'b', href: '/b', children: 'B' },
  ]
  expect(html(<List data={links} component="a" />)()).toBe('<a href="/a">A</a><a href="/b">B</a>')
  end()
  expect(html(<List data={links} component="a" wrapComponent="li" />)()).toBe('<li><a href="/a">A</a></li><li><a href="/b">B</a></li>')
})

it('makes elements that have no content', () => {
  expect(html(<List data={[{ src: '/a.png', alt: 'A' }]} component="img" />)()).toBe('<img src="/a.png" alt="A">')
})

describe('a tag name is written in the code, a text in the data stays data', () => {
  /** The same page mounted, and as the server renders it. */
  const both = async (page: () => VNodeChild): Promise<string[]> => {
    const mounted = html(page())()
    end()

    return [mounted, (await renderToString(page() as never)).replace(/<!--.*?-->/g, '')]
  }

  const twice = (expected: string): string[] => [expected, expected]

  it('a text in the field `component` is a field like the others', async () => {
    const parts = [{ component: 'Engine', name: 'Pump' }] as never[]
    const Row = (props: { name?: string; component?: string }) => <li>{`${props.name}: ${props.component}`}</li>
    expect(await both(() => <List data={parts} component={Row} />)).toEqual(twice('<li>Pump: Engine</li>'))
    expect(await both(() => <List data={parts} component="li" />)).toEqual(twice('<li component="Engine" name="Pump"></li>'))
    // The wrapper stays around it.
    expect(await both(() => <List data={parts} component={Row} wrapComponent="ul" />)).toEqual(twice('<ul><li>Pump: Engine</li></ul>'))
  })

  it('an item can bring a component, which stands without the wrapper', async () => {
    const Title = (props: { children?: VNodeChild }) => <h2>{props.children}</h2>
    const data = [{ children: 'Title', component: Title }, { children: 'Text' }]
    expect(await both(() => <List data={data} component="p" wrapComponent="div" />)).toEqual(twice('<h2>Title</h2><div><p>Text</p></div>'))
  })

  it('the fields of an item are text and attributes, never HTML', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const raw = { __html: '<i>raw</i>' }
    const data = [
      { title: 'a', dangerouslySetInnerHTML: raw },
      { title: 'b', innerHTML: '<i>raw</i>', srcdoc: '<i>raw</i>', srcDoc: '<i>raw</i>' },
      { title: 'c', children: '<i>text</i>' },
    ]
    const expected = '<li title="a"></li><li title="b"></li><li title="c">&lt;i&gt;text&lt;/i&gt;</li>'
    expect(await both(() => <List data={data} component="li" />)).toEqual(twice(expected))
    // One warning for each, however long the list is and however often it renders.
    expect(warn.mock.calls.map(([message]) => /left out (.*?) of an item/.exec(message as string)?.[1])).toEqual([
      '`dangerouslySetInnerHTML`',
      '`innerHTML`, `srcdoc`, `srcDoc`',
    ])
    expect(warn.mock.calls[0]?.[0]).toMatch(/<List component="li">.*Pass it in `itemProps`, or use a component/)
    warn.mockRestore()
  })

  it('HTML can come from `itemProps`, and a component gets every field', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const data = [{ title: 'a', srcdoc: 'data' }]
    const page = () => <List data={data} component={(p: { srcdoc?: string }) => <b>{p.srcdoc}</b>} />
    expect(await both(page)).toEqual(twice('<b>data</b>'))
    expect(warn).not.toHaveBeenCalled()
    const code = () => <List data={data} component="li" itemProps={{ dangerouslySetInnerHTML: { __html: '<i>code</i>' } }} />
    expect(await both(code)).toEqual(twice('<li title="a"><i>code</i></li>'))
    warn.mockRestore()
  })
})

it('follows a list that changes', () => {
  const data = signal(['Tea'])
  const now = html(h(List as never, { get data() { return data() }, component: 'li' }))
  expect(now()).toBe('<li>Tea</li>')
  data.set(['Coffee', 'Tea'])
  expect(now()).toBe('<li>Coffee</li><li>Tea</li>')
})

it('text among the children stays text', () => {
  expect(html(<List wrapComponent="li">{['li', 'b']}</List>)()).toBe('<li>li</li><li>b</li>')
})
