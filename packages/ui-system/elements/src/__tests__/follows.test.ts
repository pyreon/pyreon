/** Every prop of every element follows a value that changes after the page was shown. */
import { h, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import '@pyreon/runtime-dom/sanitizer'
import { follows, type Sample, type Samples, summary } from '@pyreon/test-utils/follows'
import { PyreonUI } from '@pyreon/ui-core'
import { enrichTheme } from '@pyreon/unistyle'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Props as ElementOnly } from '../Element/types'
import { Element, Iterator, List, Overlay, Portal, Text, Util } from '../index'
import type { LooseProps } from '../helpers/Iterator/types'
import type { Props as OverlayProps } from '../Overlay/component'
import type { Props as PortalProps } from '../Portal/component'
import type { Props as TextProps } from '../Text/component'
import type { Props as UtilProps } from '../Util/component'

const theme = enrichTheme({ breakpoints: { xs: 0, md: 768 } } as never)
const around = (content: VNodeChild): VNodeChild => h(PyreonUI as never, { theme }, content)

const found = async <P>(component: unknown, samples: Partial<Samples<P>>, props: Record<string, unknown> = {}): Promise<string[]> =>
  summary(await follows<P>(component, samples, { around, props }))

/** What every element of HTML takes, one of each kind. */
interface Html {
  id: string
  title: string
  class: string
  style: string
  hidden: boolean
  'aria-label': string
  'data-x': string
  onClick: () => void
}

let ran = ''

const click = (root: ParentNode, selector: string): string => {
  ran = ''
  const el = root.querySelector<HTMLElement>(selector)
  el?.click()

  return ran
}

const handlers = [() => (ran = 'first'), () => (ran = 'second')] as const

const html: Samples<Html> = {
  id: ['one', 'two'],
  title: ['one', 'two'],
  class: ['one', 'two'],
  style: ['color: red', 'color: blue'],
  hidden: [true, false],
  'aria-label': ['one', 'two'],
  'data-x': ['one', 'two'],
  onClick: { values: handlers, probe: (root) => click(root, '[data-pyr-element], .text') },
}

const slots = { beforeContent: 'before', afterContent: 'after' }
const red = 'color: red;'
const blue = 'color: blue;'

const element: Samples<Pick<ElementOnly, Exclude<keyof ElementOnly, keyof import('@pyreon/core').PyreonHTMLAttributes>>> & Samples<Pick<ElementOnly, 'children' | 'dangerouslySetInnerHTML'>> = {
  tag: 'another element, read once (manifest: Element)',
  innerRef: 'is asked for once, when the element is there',
  children: ['one', 'two'],
  content: ['one', 'two'],
  label: ['one', 'two'],
  beforeContent: ['one', 'two'],
  afterContent: ['one', 'two'],
  block: [true, false],
  equalCols: { values: [true, false], with: slots },
  equalBeforeAfter: 'measures the page, see equalBeforeAfter.test.ts',
  gap: { values: [4, 8], with: slots },
  direction: { values: ['inline', 'rows'], with: slots },
  alignX: { values: ['left', 'right'], with: slots },
  alignY: { values: ['top', 'bottom'], with: slots },
  contentDirection: ['inline', 'rows'],
  contentAlignX: ['left', 'right'],
  contentAlignY: ['top', 'bottom'],
  beforeContentDirection: { values: ['inline', 'rows'], with: slots },
  beforeContentAlignX: { values: ['left', 'right'], with: slots },
  beforeContentAlignY: { values: ['top', 'bottom'], with: slots },
  afterContentDirection: { values: ['inline', 'rows'], with: slots },
  afterContentAlignX: { values: ['left', 'right'], with: slots },
  afterContentAlignY: { values: ['top', 'bottom'], with: slots },
  css: [red, blue],
  contentCss: { values: [red, blue], with: slots },
  beforeContentCss: { values: [red, blue], with: slots },
  afterContentCss: { values: [red, blue], with: slots },
  dangerouslySetInnerHTML: [{ __html: '<b>one</b>' }, { __html: '<i>two</i>' }],
}

const { innerRef: _ref, equalBeforeAfter: _measured, tag: _tag, ...layout } = element

describe('Element follows', () => {
  it('its own props', async () => {
    expect(await found(Element, element)).toEqual([])
  }, 60_000)

  it('its own props as a button, which has a second element inside', async () => {
    // Without its HTML a new button has an empty box inside. This one has none.
    const html: Sample = { values: [{ __html: '<b>one</b>' }, { __html: '<i>two</i>' }], optional: false }
    expect(await found(Element, { ...layout, dangerouslySetInnerHTML: html } as never, { tag: 'button' })).toEqual([])
  }, 60_000)

  it('the attributes of HTML', async () => {
    expect(await found(Element, html, { children: 'x' })).toEqual([])
    expect(await found(Element, html, { ...slots, children: 'x' })).toEqual([])
    expect(await found(Element, html, { tag: 'button', children: 'x' })).toEqual([])
    expect(await found(Element, { ...html, value: ['a', 'b'], checked: [true, false], disabled: [true, false] } as never, { tag: 'input' })).toEqual([])
  }, 60_000)
})

it.each(['children', 'content', 'label', 'beforeContent', 'afterContent'])('HTML that is not there yet leaves %s on the page', (slot) => {
  for (const html of ['dangerouslySetInnerHTML', 'innerHTML']) {
    const root = document.createElement('div')
    const end = mount(around(h(Element as never, { get [html]() { return undefined }, [slot]: 'here' } as never)), root)
    expect(root.textContent).toBe('here')
    end()
  }
})

describe('Text follows', () => {
  const text: Samples<Pick<TextProps, 'label' | 'children' | 'paragraph' | 'tag' | 'css'>> = {
    label: ['one', 'two'],
    children: ['one', 'two'],
    paragraph: 'another element, read once (manifest: Text)',
    tag: 'another element, read once (manifest: Text)',
    css: [red, blue],
  }
  it('its own props', async () => {
    expect(await found(Text, text)).toEqual([])
  })
  it('the attributes of HTML', async () => {
    expect(await found(Text, { ...html, onClick: { values: handlers, probe: (root: HTMLElement) => click(root, 'span,p') } }, { tag: 'span', children: 'x' })).toEqual([])
  })
})

const item = (props: { children?: VNodeChild; name?: string; title?: string }): VNodeChild => h('li', { title: () => props.title }, (() => props.name ?? props.children) as VNodeChild)
const other = (props: { children?: VNodeChild; name?: string; title?: string }): VNodeChild => h('b', { title: () => props.title }, (() => props.name ?? props.children) as VNodeChild)
const wrap = (props: { children?: VNodeChild; title?: string }): VNodeChild => h('div', { title: () => props.title }, (() => props.children) as VNodeChild)

const iterator: Samples<LooseProps> = {
  children: [h('i', null, 'one'), h('b', null, 'two')],
  data: { values: [['a', 'b'], ['b', 'c', 'd']], with: { component: item } },
  component: { values: [item, other], with: { data: ['a'] } },
  valueName: { values: ['name', 'title'], with: { data: ['a'], component: item } },
  wrapComponent: { values: [wrap, other], with: { data: ['a'], component: item } },
  itemProps: { values: [{ title: 'one' }, () => ({ title: 'two' })], with: { data: ['a'], component: item } },
  wrapProps: { values: [{ title: 'one' }, () => ({ title: 'two' })], with: { data: ['a'], component: item, wrapComponent: wrap } },
  by: 'names the items for the next change, it is not on the page',
}

describe('lists follow', () => {
  it('Iterator', async () => {
    expect(await found(Iterator, iterator)).toEqual([])
  })
  it('List', async () => {
    const { children: _own, ...rest } = layout
    const { content: _c, label: _l, dangerouslySetInnerHTML: _h, ...ofElement } = rest
    expect(await found(List, iterator)).toEqual([])
    expect(await found(List, iterator, { rootElement: true })).toEqual([])
    expect(await found(List, { ...html, ...ofElement } as never, { rootElement: true, data: ['a'], component: item })).toEqual([])
  }, 60_000)
})

describe('what stands elsewhere follows', () => {
  let places: HTMLElement[]
  beforeEach(() => {
    places = ['one', 'two'].map((id) => Object.assign(document.body.appendChild(document.createElement('aside')), { id }))
  })
  afterEach(() => {
    for (const place of places) place.remove()
  })

  it('Portal', async () => {
    const portal: Samples<PortalProps> = {
      DOMLocation: 'another place, read once (manifest: Portal)',
      children: ['one', 'two'],
      tag: 'another element, read once (manifest: Portal)',
    }
    expect(await found(Portal, portal, { children: 'x' })).toEqual([])
  })

  it('Util', async () => {
    const child = (props: object): VNodeChild => h('i', props as never, 'one')
    const util: Samples<UtilProps> = {
      children: 'the elements to dress, read once (manifest: Util)',
      className: ['one', 'two'],
      style: [{ color: 'red' }, { color: 'blue' }],
    }
    expect(await found(Util, util, { children: child })).toEqual([])
  })

  it('Overlay', async () => {
    const trigger = (props: Record<string, unknown>): VNodeChild => h('button', props, 'open')
    const box = (props: Record<string, unknown>): VNodeChild =>
      h('div', { ref: props.ref as never, role: () => props.role as never, id: () => props.id as never, 'aria-modal': () => props['aria-modal'] as never, title: () => `${props.align} ${props.alignX} ${props.alignY}` }, 'content')
    const open = { isOpen: true }
    const openThen = (what: (root: HTMLElement) => void) => (root: HTMLElement): unknown => {
      what(root)

      return !!document.querySelector('[title*="left"],[title*="right"],[title*="bottom"],[title*="top"]')
    }
    const press = openThen((root) => root.querySelector('button')?.click())
    const escape = openThen(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    const overlay: Partial<Samples<OverlayProps>> = {
      children: 'a function that is called each time it opens',
      trigger: 'a function that is called once, with props that follow',
      DOMLocation: { values: [places[0], places[1]], with: open },
      isOpen: 'the first state only (manifest: useOverlay)',
      openOn: { values: ['click', 'manual'], probe: press },
      closeOn: { values: ['clickOnTrigger', 'manual'], with: open, probe: press },
      type: { values: ['modal', 'tooltip'], with: open },
      align: { values: ['bottom', 'top'], with: open },
      alignX: { values: ['left', 'right'], with: open },
      alignY: { values: ['bottom', 'top'], with: { ...open, align: 'left' } },
      disabled: { values: [true, false], probe: press },
      closeOnEsc: { values: [true, false], with: open, probe: escape },
      onOpen: { values: handlers, probe: (root) => click(root, 'button') },
    }
    expect(await found(Overlay, overlay, { trigger, children: box })).toEqual([])
  }, 60_000)
})
