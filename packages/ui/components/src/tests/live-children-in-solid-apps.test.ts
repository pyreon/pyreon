/**
 * What stands between the tags of a component of ours in an app that is written for Solid. The body of a component runs once
 * there, and one expression between its tags is a live prop. So a component that reads its children once has to hand them on
 * as a function. The rows of a `kinetic()` stagger and group are in the tests of that package.
 */
import attrs from '@pyreon/attrs'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import * as coolgrid from '@pyreon/coolgrid'
import * as elements from '@pyreon/elements'
import { fade, kinetic } from '@pyreon/kinetic'
import * as rocket from '@pyreon/rocketstyle'
import { styled } from '@pyreon/styler'
import { PyreonUI } from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import { afterEach, expect, it } from 'vitest'
import { createSignal, render } from '../../../../tools/solid-compat/src/index'
import { _live } from '../../../../tools/solid-compat/src/internal'
import { jsx as solidJsx } from '../../../../tools/solid-compat/src/jsx-runtime'

type Props = Record<string, unknown>

const jsx = solidJsx as (type: unknown, props: Props) => VNodeChild
const { Col, Container, Row } = coolgrid
const { Element, Iterator, List, Overlay, OverlayProvider, Portal, Text, Util } = elements
const Own = Element as ComponentFn

/** Each place gets one live expression. */
const places: [string, (child: unknown) => VNodeChild][] = [
  ['Element', (child) => jsx(Element, { children: child })],
  ['Element with more around it', (child) => jsx(Element, { beforeContent: '', afterContent: '', children: child })],
  ['Element before its content', (child) => jsx(Element, { beforeContent: child, children: '' })],
  ['Element with `content`', (child) => jsx(Element, { content: child })],
  ['Element with `label`', (child) => jsx(Element, { label: child })],
  ['Element as a button', (child) => jsx(Element, { tag: 'button', children: child })],
  ['Text', (child) => jsx(Text, { children: child })],
  ['Text with `label`', (child) => jsx(Text, { label: child })],
  ['Portal', (child) => jsx(Portal, { children: child })],
  ['Util', (child) => jsx(Util, { className: 'own', children: child })],
  ['Iterator', (child) => jsx(Iterator, { children: child })],
  ['List', (child) => jsx(List, { children: child })],
  ['List with wrapComponent', (child) => jsx(List, { wrapComponent: 'li', children: child })],
  ['List with a root', (child) => jsx(List, { rootElement: true, children: child })],
  ['Overlay as its trigger', (child) => jsx(Overlay, { trigger: jsx('div', { children: child }), children: '' })],
  ['Overlay when it is open', (child) => jsx(Overlay, { isOpen: true, trigger: '', children: jsx('div', { children: child }) })],
  ['OverlayProvider', (child) => jsx(OverlayProvider, { children: child })],
  ['Container', (child) => jsx(Container, { children: child })],
  ['Row', (child) => jsx(Row, { children: child })],
  ['Col', (child) => jsx(Col, { size: 3, children: child })],
  ['PyreonUI', (child) => jsx(PyreonUI, { theme, children: child })],
  ["styled('p')", (child) => jsx(styled('p')`color: red;`, { children: child })],
  ["styled('p') with props", (child) => jsx(styled('p')`color: ${(props) => props.tone as string};`, { tone: 'red', children: child })],
  ['styled(Element)', (child) => jsx(styled(Own)`color: red;`, { children: child })],
  ['attrs(Element)', (child) => jsx(attrs({ name: 'Own', component: Own }), { children: child })],
  ['rocketstyle(Element)', (child) => jsx(rocket.rocketstyle()({ name: 'Own', component: Own }), { children: child })],
  ['rocketstyle(List)', (child) => jsx(rocket.rocketstyle()({ name: 'OwnList', component: List as ComponentFn }), { children: child })],
  ["kinetic('div')", (child) => jsx(kinetic('div').preset(fade), { show: true, children: child })],
  ['.collapse()', (child) => jsx(kinetic('div').collapse(), { show: true, children: child })],
]

const kinds: [string, (n: number) => unknown, (n: number) => string][] = [
  ['a text', (n) => `n${n}`, (n) => `n${n}`],
  ['a condition', (n) => (n % 2 ? jsx('b', { children: 'odd' }) : jsx('i', { children: 'even' })), (n) => (n % 2 ? 'odd' : 'even')],
  ['a list', (n) => Array.from({ length: n }, (_, at) => jsx('b', { children: `r${at}` })), (n) => ['', 'r0', 'r0r1', 'r0r1r2'][n]!],
]

/** An animation needs an element, and a text is none. */
const isShown = (place: string, kind: string): boolean => kind !== 'a text' || !(place.startsWith('kinetic') || place === '.collapse()')

let stop = (): void => {}

afterEach(() => {
  stop()
  document.body.innerHTML = ''
})

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

it.each(
  places.flatMap(([place, show]) => kinds.filter(([kind]) => isShown(place, kind)).map(([kind, make, text]) => ({ place, kind, show, make, text }))),
)('$kind in $place follows the signal', async ({ show, make, text }) => {
  const [n, setN] = createSignal(1)
  stop = render(() => show(_live(() => make(n()))) as never, document.body.appendChild(document.createElement('div')))
  const seen: string[] = []
  for (const next of [1, 2, 3]) {
    setN(next)
    await settled()
    seen.push(document.body.textContent)
  }
  expect(seen).toEqual([1, 2, 3].map(text))
})
