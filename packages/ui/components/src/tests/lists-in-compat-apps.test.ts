/**
 * A list that wraps each child, in an app that is written for React or Preact: every child has its own wrapper, also the
 * ones of the next render. The same for a component of the app that takes its children apart and is shown by one of ours.
 */
import attrs from '@pyreon/attrs'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { List } from '@pyreon/elements'
import { toChildArray } from '@pyreon/preact-compat'
import { useState as preactState } from '@pyreon/preact-compat/hooks'
import { jsx as preactJsx } from '@pyreon/preact-compat/jsx-runtime'
import { Children, useState as reactState } from '@pyreon/react-compat'
import { jsx as reactJsx } from '@pyreon/react-compat/jsx-runtime'
import { mount } from '@pyreon/runtime-dom'
import { describe, expect, it } from 'vitest'

type Props = Record<string, unknown>
type Make = (type: unknown, props: Props) => VNodeChild

const layers: [string, Make, typeof reactState, (children: VNodeChild) => VNodeChild[]][] = [
  ['React', reactJsx as Make, reactState, (children) => Children.toArray(children)],
  ['Preact', preactJsx as Make, preactState as typeof reactState, (children) => toChildArray(children)],
]

describe.each(layers)('in a %s app', (_, jsx, useState, toArray) => {
  const Item = ({ children, title }: Props) => jsx('li', { title, children })
  const Mine = ({ children }: { children?: VNodeChild }) => {
    const all = toArray(children)

    return jsx('ul', { children: all.map((child, i) => jsx('li', { key: i, title: `${i + 1} of ${all.length}`, children: child })) })
  }
  const bold = (key: string) => jsx('b', { key, children: key })
  const wrapProps = (_item: unknown, at: { position: number }) => ({ title: `${at.position}` })

  it.each<[string, unknown, Props, (i: number, length: number) => string]>([
    ['List with wrapComponent', List, { wrapComponent: Item }, () => ''],
    ['List with wrapProps', List, { wrapComponent: Item, wrapProps }, (i) => `${i + 1}`],
    ['a component of the app', attrs({ name: 'Mine', component: Mine as ComponentFn }), {}, (i, length) => `${i + 1} of ${length}`],
  ])('%s has each child on its own', async (_name, type, props, title) => {
    const box = document.body.appendChild(document.createElement('div'))
    // Several, one alone, none, and one that comes and goes.
    const rounds: [VNodeChild, string][] = [
      [[bold('x'), bold('y')], 'xy'],
      [[bold('x'), null], 'x'],
      [[bold('x'), bold('y'), bold('z')], 'xyz'],
      [bold('w'), 'w'],
      [null, ''],
      [bold('v'), 'v'],
      ['text', 'text'],
    ]
    let set: (n: number) => void = () => {}
    const App = () => {
      const [n, setN] = useState(0)
      set = setN

      return jsx(type, { ...props, children: rounds[n]![0] })
    }
    const end = mount(jsx(App, {}), box)
    for (const [n, [children, text]] of rounds.entries()) {
      if (n) set(n)
      await new Promise((resolve) => setTimeout(resolve, 10))
      const items = [...box.querySelectorAll('li')].filter((li) => li.textContent)
      const texts = Array.isArray(children) ? [...text] : text ? [text] : []
      expect(items.map((li) => li.textContent)).toEqual(texts)
      expect(items.map((li) => li.title)).toEqual(texts.map((_text, i) => title(i, texts.length)))
    }
    end()
    box.remove()
  })
})
