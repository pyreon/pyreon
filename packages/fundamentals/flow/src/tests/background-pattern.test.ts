/** Every `<Background>` paints its own pattern: an id counts for the whole document, and several flows can be on one page. */
import { h } from '@pyreon/core'
import { _resetIdCounter } from '@pyreon/core/internal'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { mountReactive } from '@pyreon/test-utils'
import { afterEach, expect, it } from 'vitest'
import { Background } from '../components/background'
import { Flow } from '../components/flow-component'
import { createFlow } from '../flow'
import type { BackgroundProps } from '../types'

const flowWith = (...backgrounds: BackgroundProps[]) =>
  h(Flow, { instance: createFlow({ nodes: [], edges: [] }) }, ...backgrounds.map((props) => h(Background, { ...props })))

/** What each background is painted with, found as a browser does: the first element of the document with that id. */
const painted = (root: Element) =>
  [...root.querySelectorAll('.pyreon-flow-background')].map((svg) => {
    const id = svg.querySelector('rect')!.getAttribute('fill')!.slice('url(#'.length, -1)
    const pattern = document.getElementById(id)

    return [svg.contains(pattern), pattern?.getAttribute('width'), pattern?.querySelector('circle')?.style.fill]
  })

const TWO: BackgroundProps[] = [
  { gap: 10, color: 'red' },
  { gap: 40, color: 'blue' },
]

const OWN = [
  [true, '10', 'red'],
  [true, '40', 'blue'],
]

const ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0)) end()
})

it.each([
  ['two flows on one page', () => TWO.map((props) => flowWith(props))],
  ['two backgrounds in one flow', () => flowWith(...TWO)],
])('%s', (_name, view) => {
  const { container, cleanup } = mountReactive(view())
  ends.push(cleanup)
  expect(painted(container)).toEqual(OWN)
})

it('two flows of a page from the server, before and after hydration', async () => {
  const root = document.body.appendChild(document.createElement('div'))
  ends.push(() => root.remove())
  root.innerHTML = await renderToString(h('main', null, ...TWO.map((props) => flowWith(props))))
  const ids = () => [...root.querySelectorAll('pattern')].map((pattern) => pattern.id)
  const sent = ids()
  expect(painted(root)).toEqual(OWN)
  // A page that has just loaded counts from 1.
  _resetIdCounter()
  ends.unshift(hydrateRoot(root, h('main', null, ...TWO.map((props) => flowWith(props)))))
  expect(painted(root)).toEqual(OWN)
  expect(ids()).toEqual(sent)
})
