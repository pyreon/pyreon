/**
 * Real-Chromium twin of `hydrate-empty-element.test.tsx`: here `<style>`, `<script>`,
 * `<noscript>` and `<iframe>` hold a text whatever the server wrote into them, a
 * `<template>` holds nothing, and a custom element fills itself as soon as it is parsed.
 * Each page is hydrated twice, compiled and with `h()`.
 */
import { h, onMount } from '@pyreon/core'
import { query } from '@pyreon/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { hydrateRoot, onHydrationMismatch } from '../index'
import * as compiled from './fixtures/empty-elements.fixture'

customElements.define(
  'x-fills-itself',
  class extends HTMLElement {
    connectedCallback() {
      if (this.firstChild === null) this.append(document.createElement('hr'), 'own')
    }
  },
)

const open: (() => void)[] = []

afterEach(() => {
  for (const close of open.splice(0).toReversed()) close()
})

const around = (box: string): string => `<main>${box}<b>z</b></main>`
const written = (tag: string, props: object = {}) => () => h('main', null, h(tag, { id: 'box', ...props }), h('b', null, 'z'))

function hydrate(html: string, App: unknown, props: object | null = null, before?: (box: Element) => void) {
  const host = document.createElement('div')
  document.body.append(host)
  host.innerHTML = html
  const box = query<HTMLElement>(host, '#box')
  const [main, last] = [host.querySelector('main'), host.querySelector('b')]
  before?.(box)
  const reports: string[] = []
  open.push(onHydrationMismatch((m) => reports.push(m.type)), () => host.remove(), hydrateRoot(host, h(App as never, props as never)))
  expect(host.querySelector('main')).toBe(main)
  expect(host.querySelector('b')).toBe(last)

  return { box, reports, same: host.querySelector('#box') === box, page: host.innerHTML.replace(/<!--.*?-->/g, '') }
}

describe('an element that the browser renders empty (real Chromium)', () => {
  it.each([
    ['div', compiled.Div, '<i>sent</i>'],
    ['select', compiled.Select, '<option>sent</option>'],
  ])('<%s> loses an element', (tag, App, sent) => {
    for (const each of [App, written(tag)]) {
      const r = hydrate(around(`<${tag} id="box">${sent}</${tag}>`), each)
      expect(r.same).toBe(true)
      expect(r.box.childNodes).toHaveLength(0)
      expect(r.reports).toHaveLength(1)
    }
  })

  it.each([
    ['style', '#none { color: red }'],
    ['script', '{"a":1}'],
    ['noscript', '<i>sent</i>'],
    ['iframe', '<i>sent</i>'],
    ['div', 'sent'],
  ])('<%s> loses its text', (tag, sent) => {
    const r = hydrate(around(`<${tag} id="box">${sent}</${tag}>`), written(tag))
    expect(r.same).toBe(true)
    expect(r.box.childNodes).toHaveLength(0)
    expect(r.reports).toHaveLength(1)
  })

  it('what the browser reads as nothing is no difference', () => {
    for (const App of [compiled.Template, written('template')]) {
      const r = hydrate(around('<template id="box"><i>sent</i></template>'), App)
      expect(r.same).toBe(true)
      expect(r.reports).toEqual([])
    }
  })

  it('an empty <iframe> is the same document afterwards', () => {
    for (const App of [compiled.Iframe, written('iframe', { title: 't' })]) {
      const inside: { doc?: Document | null } = {}
      const r = hydrate(around('<iframe id="box" title="t"></iframe>'), App, null, (box) => (inside.doc = (box as HTMLIFrameElement).contentDocument))
      expect(r.same).toBe(true)
      expect((r.box as HTMLIFrameElement).contentDocument).toBe(inside.doc)
      expect(r.reports).toEqual([])
    }
  })
})

describe('what fills an element itself (real Chromium)', () => {
  it('a custom element keeps its content', () => {
    for (const App of [compiled.Custom, written('x-fills-itself')]) {
      const nodes: ChildNode[] = []
      const r = hydrate(around('<x-fills-itself id="box"></x-fills-itself>'), App, null, (box) => nodes.push(...box.childNodes))
      expect(nodes).toHaveLength(2)
      expect([...r.box.childNodes]).toEqual(nodes)
      expect(r.reports).toEqual([])
    }
  })

  it('a <textarea> keeps what was typed and what the server sent', () => {
    const r = hydrate(around('<textarea id="box">draft</textarea>'), written('textarea'), null, (box) => {
      ;(box as HTMLTextAreaElement).value = 'typed'
    })
    expect((r.box as HTMLTextAreaElement).value).toBe('typed')
    expect((r.box as HTMLTextAreaElement).defaultValue).toBe('draft')
    expect(r.reports).toEqual([])
  })

  it.each([
    ['true', '', compiled.Editable, written('div', { contenteditable: 'true' })],
    ['plaintext-only', '', compiled.PlainText, written('div', { contenteditable: 'plaintext-only' })],
    ['true', '<p style="min-height: 1em"></p>', compiled.InEditable, () => h('main', null, h('div', { id: 'box', contenteditable: 'true' }, h('p', { style: 'min-height: 1em' })), h('b', null, 'z'))],
  ])('contenteditable="%s" keeps what was typed, sent as "%s"', async (value, inside, ...apps) => {
    for (const App of apps) {
      const host = document.createElement('div')
      document.body.append(host)
      open.push(() => host.remove())
      host.innerHTML = around(`<div id="box" contenteditable="${value}">${inside}</div>`)
      const box = query<HTMLElement>(host, '#box')
      await userEvent.click(box)
      await userEvent.keyboard('typed')
      const text = document.getSelection()?.anchorNode
      expect(text?.textContent).toBe('typed')
      const reports: string[] = []
      open.push(onHydrationMismatch((m) => reports.push(m.type)), hydrateRoot(host, h(App as never, null)))
      expect(box.textContent).toBe('typed')
      expect(box.contains(text as Node)).toBe(true)
      // The caret is where it was: the visitor goes on typing.
      await userEvent.keyboard(', more')
      expect(box.textContent).toBe('typed, more')
      expect(reports).toEqual([])
      for (const close of open.splice(0).toReversed()) close()
    }
  })

  it('a script does it in a ref or in onMount', () => {
    const fill = (el: Element | null) => void el?.append(document.createElement('hr'))
    const inMount = (App: unknown) => () => {
      onMount(() => fill(document.querySelector('#box')))

      return h(App as never, null)
    }
    for (const App of [compiled.Ref, written('div', { ref: fill }), inMount(compiled.Div), inMount(written('div'))]) {
      const r = hydrate(around('<div id="box"></div>'), App, { fill })
      expect(r.page).toBe(around('<div id="box"><hr></div>'))
      expect(r.reports).toEqual([])
      for (const close of open.splice(0).toReversed()) close()
    }
  })

  it('a script did it before, and the element says so with `dangerouslySetInnerHTML`', () => {
    for (const App of [compiled.Kept, written('div', { dangerouslySetInnerHTML: { __html: '' } })]) {
      let frame: Element | null = null
      const r = hydrate(around('<div id="box"></div>'), App, null, (box) => {
        box.append((frame = document.createElement('iframe')))
      })
      expect([...r.box.childNodes]).toEqual([frame])
      expect(r.reports).toEqual([])
    }
  })
})
