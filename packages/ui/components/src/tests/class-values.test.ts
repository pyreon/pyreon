/**
 * `class` takes the same values on a styled component as on a plain element:
 * text, a list, an object, a mix of them, or an accessor. The expected class is
 * the one the plain `<div>` gets, after the generated ones. Every styling layer
 * is in the table, because the value passes through all of them, and the server
 * writes the class the client starts with.
 */
import type { ClassValue } from '@pyreon/core'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const load = async () => {
  const core = await import('@pyreon/core')
  const { signal } = await import('@pyreon/reactivity')
  const { mount } = await import('@pyreon/runtime-dom')
  const { renderToString } = await import('@pyreon/runtime-server')
  const { styled } = await import('@pyreon/styler')
  const { cpseStyled } = await import('@pyreon/unistyle')
  const { Col, Container, Row } = await import('@pyreon/coolgrid')
  const { Element, Text } = await import('@pyreon/elements')
  const { PyreonUI } = await import('@pyreon/ui-core')
  const { theme } = await import('@pyreon/ui-theme')
  const { Badge, Button } = await import('../index')
  const Box = styled('div')`color: red;`
  const components: Record<string, unknown> = {
    'styled(tag)': Box,
    'styled(tag) with a function': styled('div')`color: ${(p: { $c?: string }) => p.$c ?? 'red'};`,
    'styled(styled)': styled(Box as never)`top: 0;`,
    'styled without CSS': styled('div')``,
    cpseStyled: cpseStyled('div'),
    Element,
    Text,
    Container,
    Row,
    Col,
    'rocketstyle Badge': Badge,
    'rocketstyle Button': Button,
  }
  const page = (Comp: unknown, props: Record<string, unknown>) =>
    core.h(PyreonUI as never, { theme }, core.h(Comp as never, { ...props, 'data-t': '' } as never, 'x'))

  return { ...core, signal, mount, renderToString, components, page }
}

type Kit = Awaited<ReturnType<typeof load>>
let client: Kit
let server: Kit

beforeAll(async () => {
  client = await load()
  vi.resetModules()
  vi.stubGlobal('document', undefined)
  server = await load()
  vi.unstubAllGlobals()
}, 60_000)

const names = [
  'styled(tag)',
  'styled(tag) with a function',
  'styled(styled)',
  'styled without CSS',
  'cpseStyled',
  'Element',
  'Text',
  'Container',
  'Row',
  'Col',
  'rocketstyle Badge',
  'rocketstyle Button',
]

const values: [string, ClassValue][] = [
  ['text', 'a b'],
  ['a list', ['a', false, 'b', null]],
  ['an object', { on: true, off: false }],
  ['a mix', ['a', ['b', { c: true, d: false }], undefined]],
  ['an accessor in an object', { on: () => true, off: () => false }],
  ['an empty list', [false, null]],
  ['an object with nothing on', { off: false }],
  ['true', true],
]

let cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups) c()
  cleanups = []
})

const render = (Comp: unknown, props: Record<string, unknown>): Element => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const dispose = client.mount(client.page(Comp, props), root)
  cleanups.push(() => {
    dispose()
    root.remove()
  })

  return root.querySelector('[data-t]') as Element
}

/** The class attribute of the element in a server render; null when it has none. */
const onServer = async (Comp: unknown, props: Record<string, unknown>): Promise<string | null> => {
  const html = await server.renderToString(server.page(Comp, props))
  const tag = html.match(/<\w+(?=[^>]*data-t)[^>]*>/)![0]

  return tag.match(/ class="([^"]*)"/)?.[1] ?? null
}

/** The class without the generated names. Two spaces or one at an end would stay. */
const own = (cls: string | null): string => (cls ?? '').replace(/^pyr-\w+(?: pyr-\w+)*(?: (?=\S)|$)/, '')
const ownOf = (el: Element): string => own(el.getAttribute('class'))

/** The four ways a value arrives: as itself, as an accessor, and both from the compiler. */
const forms = (value: ClassValue, _rp: Kit['_rp']): unknown[] => [
  value,
  () => value,
  _rp(() => value),
  _rp(() => (() => value) as never),
]

describe.each(names)('class on %s', (name) => {
  it.each(values)('takes %s, on the client and on the server', async (_label, value) => {
    const expected = ownOf(render('div', { class: value }))
    const serverForms = forms(value, server._rp)
    for (const [i, cls] of forms(value, client._rp).entries()) {
      const first = render(client.components[name], { class: cls }).getAttribute('class')
      expect(own(first)).toBe(expected)
      expect((await onServer(server.components[name], { class: serverForms[i] })) ?? '').toBe(first ?? '')
    }
  })

  it('follows a signal in a list, an object and an accessor', () => {
    const { _rp, signal } = client
    const on = signal(true)
    const live = [
      _rp(() => ['a', on() && 'b']),
      _rp(() => ({ a: true, b: on() })),
      () => (on() ? 'a b' : 'a'),
      () => ['a', { b: on }],
    ].map((cls) => render(client.components[name], { class: cls }))
    expect(live.map(ownOf)).toEqual(['a b', 'a b', 'a b', 'a b'])
    on.set(false)
    expect(live.map(ownOf)).toEqual(['a', 'a', 'a', 'a'])
    on.set(true)
    expect(live.map(ownOf)).toEqual(['a b', 'a b', 'a b', 'a b'])
  })
})

it('the table above holds every component of the kit', () => {
  expect(Object.keys(client.components)).toEqual(names)
})
