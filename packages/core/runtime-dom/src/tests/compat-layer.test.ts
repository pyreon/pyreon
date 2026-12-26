/**
 * What the React and the Preact layer share (`@pyreon/runtime-dom/compat`), as
 * the smallest layer that can be made of it. The same cases run in both layers.
 */
import { ErrorBoundary, Fragment, Portal, Suspense, type VNodeChild } from '@pyreon/core'
import {
  apiCases,
  classCases,
  compatAct,
  type CompatLayer,
  elementCases,
  failedRunCases,
  type FailingLayer,
  hookCases,
  instanceCases,
  nativeCases,
  useCases,
} from '@pyreon/test-utils/compat'
import { describe, expect, it } from 'vitest'
import * as compat from '../compat'
import { hydrateRoot, mount } from '../index'

const { compatElement, elementArgs, endRootOf, hydrateInto, renderInto, rootOf, wrapComponent } = compat

const h = ((type: string, props: null, ...children: VNodeChild[]) =>
  compatElement(wrapComponent, type, ...elementArgs(props, children))) as CompatLayer['h']

const open = (el: Element) => () => rootOf((view) => mount(view, el))

const layer = {
  ...compat,
  name: 'compat',
  h,
  Fragment,
  ErrorBoundary,
  // As in the layers, where the fallback may be left out.
  Suspense: Suspense as compat.FunctionComponent<{ fallback?: VNodeChild; children?: VNodeChild }>,
  createPortal: (children: VNodeChild, target: Element) => Portal({ target, children }),
  root: (el: Element) => open(el)(),
  hydrate: (el: Element, view: VNodeChild) =>
    hydrateInto(el, view, () => rootOf((first) => hydrateRoot(el, first), { view })),
  act: compatAct,
}

describe('@pyreon/runtime-dom/compat', () => {
  instanceCases(layer)
  hookCases(layer)
  classCases(layer)
  elementCases(layer)
  nativeCases(layer)
  apiCases(layer)
  useCases(layer)
  failedRunCases({ jsx: h as unknown as FailingLayer['jsx'], useNumber: () => compat.useState(0) })

  it('effects follow their render without a timer, however many there were before', async () => {
    const el = document.createElement('div')
    const ran: number[] = []
    let set!: (n: number) => void
    const App = () => {
      const [n, setN] = compat.useState(0)
      set = setN
      compat.useEffect(() => void ran.push(n), [n])

      return h('p', null, n)
    }
    renderInto(el, h(App), open(el))
    for (let n = 1; n < 60; n++) {
      set(n)
      for (let i = 0; i < 4; i++) await Promise.resolve()
      expect(ran.at(-1)).toBe(n)
    }
    endRootOf(el)
  })

  describe('one root per container', () => {
    const text = (el: Element) => el.innerHTML.replace(/<!--.*?-->/gs, '')

    it('renderInto updates it, endRootOf ends it once', () => {
      const el = document.createElement('div')
      renderInto(el, h('p', null, 'one'), open(el))
      const node = el.querySelector('p')
      renderInto(el, h('p', null, 'two'), open(el))
      expect(el.querySelector('p')).toBe(node)
      expect(text(el)).toBe('<p>two</p>')
      expect([endRootOf(el), endRootOf(el)]).toEqual([true, false])
      expect(el.childNodes).toHaveLength(0)
    })

    it('hydrateInto takes over the page, and the next call updates it', () => {
      const el = document.createElement('div')
      el.innerHTML = '<p>one</p>'
      const node = el.querySelector('p')
      const hydrate = (view: VNodeChild) =>
        hydrateInto(el, view, () => rootOf((first) => hydrateRoot(el, first), { view }))
      const Shows = ({ text: shown }: { text: string }) => h('p', { title: compat.useState(() => shown)[0] }, shown)
      hydrate(h(Shows, { text: 'one' }))
      hydrate(h(Shows, { text: 'two' }))
      expect(el.querySelector('p')).toBe(node)
      expect(text(el)).toBe('<p title="one">two</p>')
      endRootOf(el)
    })
  })
})
