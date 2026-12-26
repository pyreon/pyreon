/** @jsxImportSource @pyreon/core */
/** A tag name as `component` of List and Iterator makes one element per item. */
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, expect, it } from 'vitest'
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

it('an item can name its own', () => {
  const data = [{ children: 'Title', component: 'h2' as const }, { children: 'Text' }]
  expect(html(<List data={data} component="p" />)()).toBe('<h2>Title</h2><p>Text</p>')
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
