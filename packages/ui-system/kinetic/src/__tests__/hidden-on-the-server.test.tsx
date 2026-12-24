/**
 * The server sends an element hidden, the browser has it open from its first
 * render: a stored "open", a media query, `useIntersection`. Kinetic renders
 * the open element without its hidden class and style, so the ones of the
 * server stayed on the element: a fade was invisible until it was closed and
 * opened again.
 */
import type { VNode } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fade, kinetic } from '../index'
import Stagger from '../Stagger'
import Transition from '../Transition'

type Show = { show: () => boolean }
const Fade = kinetic('div').preset(fade)
const Classes = kinetic('div').leaveClass({ active: 'leave', to: 'gone' })
const List = kinetic('ul').preset(fade).stagger({ intervalMs: 10 })
const Box = (props: Record<string, unknown>) => h('section', props, props.children as VNode)
const styles = { enterStyle: { opacity: 0 }, enterToStyle: { opacity: 1 } }

const shapes: Record<string, (p: Show) => VNode> = {
  'kinetic, preset': (p) => h(Fade, p, 'text'),
  'kinetic, own style': (p) => h(Fade, { ...p, style: { color: 'red' } }, 'text'),
  'kinetic, own style as text': (p) => h(Fade, { ...p, style: 'color: red' }, 'text'),
  'kinetic, own live style': (p) => h(Fade, { ...p, style: () => ({ color: 'red' }) } as never, 'text'),
  'kinetic, classes': (p) => h(Classes, p, 'text'),
  'kinetic, classes and an own class': (p) => h(Classes, { ...p, class: 'card' }, 'text'),
  'kinetic, stagger': (p) => h(List, p, h('li', null, 'one'), h('li', null, 'two')),
  'kinetic, classes with free space': (p) => h(kinetic('div').leaveClass({ to: ' gone\n   away ' }), p, 'text'),
  'kinetic, a custom property': (p) => h(kinetic('div').leaveTo({ '--gone': '4px' } as never), p, 'text'),
  'Transition, style': (p) => h(Transition, { ...p, ...styles }, h('div', null, 'text')),
  'Transition, class': (p) => h(Transition, { ...p, leaveTo: 'gone' }, h('div', null, 'text')),
  'Transition, a component as its child': (p) => h(Transition, { ...p, ...styles, leaveTo: 'gone' }, h(Box, null, 'text')),
  Stagger: (p) => h(Stagger, { ...p, ...styles, leaveTo: 'gone' }, h('p', null, 'one'), h('p', null, 'two')),
}

let host: HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  host.remove()
  vi.restoreAllMocks()
})

it.each(Object.keys(shapes))('%s: what the browser has open is not left hidden', async (name) => {
  const page = (open: boolean): VNode => shapes[name]!({ show: () => open })
  host.innerHTML = await renderToString(page(false))
  expect(host.innerHTML).toMatch(/opacity: ?0|gone/)

  const dispose = hydrateRoot(host, page(true))
  expect(host.textContent).toMatch(/^(text|onetwo)$/)
  expect(host.innerHTML).not.toMatch(/opacity: ?0|gone/)
  if (name.includes('own class')) expect(host.firstElementChild!.className).toBe('card')
  if (/own.* style/.test(name)) expect((host.firstElementChild as HTMLElement).style.color).toBe('red')
  dispose()
})

it('what the user gives the element stays, also the same class or declaration', async () => {
  const own: Record<string, (p: Show) => VNode> = {
    object: (p) => h(Fade, { ...p, style: { opacity: 0, color: 'red' } }, 'text'),
    text: (p) => h(Fade, { ...p, style: 'opacity: 0; color: red' }, 'text'),
    'live style': (p) => h(Fade, { ...p, style: () => ({ opacity: 0, color: 'red' }) } as never, 'text'),
    'another value': (p) => h(Fade, { ...p, style: { opacity: 0.5, color: 'red' } }, 'text'),
    class: (p) => h(Classes, { ...p, class: 'gone card' }, 'text'),
    'class, at the end': (p) => h(Classes, { ...p, class: 'card gone' }, 'text'),
    'live class': (p) => h(Classes, { ...p, class: () => 'gone card' } as never, 'text'),
  }
  const seen: Record<string, string> = {}
  for (const [name, make] of Object.entries(own)) {
    host.innerHTML = await renderToString(make({ show: () => false }))
    const dispose = hydrateRoot(host, make({ show: () => true }))
    const el = host.firstElementChild as HTMLElement
    seen[name] = [el.style.opacity, el.style.color, [...el.classList].toSorted().join(' ')].filter(Boolean).join(', ')
    dispose()
  }
  expect(seen).toEqual({
    object: '0, red',
    text: '0, red',
    'live style': '0, red',
    'another value': '0.5, red',
    class: 'card gone',
    'class, at the end': 'card gone',
    'live class': 'card gone',
  })
})

it('.collapse(): an open wrapper does not keep cutting off what is in it', async () => {
  const Panel = kinetic('div').collapse()
  host.innerHTML = await renderToString(h(Panel, { show: () => false }, 'text'))
  expect(host.innerHTML).toContain('overflow: hidden')
  const dispose = hydrateRoot(host, h(Panel, { show: () => true }, 'text'))
  expect((host.firstElementChild as HTMLElement).style.overflow).toBe('')
  expect((host.firstElementChild as HTMLElement).style.height).toBe('auto')
  dispose()
})

it('a value that a component child sets itself stays', async () => {
  const Own = (props: Record<string, unknown>) =>
    h('section', { ref: props.ref, class: ['own', props.class], style: { ...(props.style as object), opacity: 0.4 } }, 'text')
  const page = (open: boolean) => h(Transition, { show: () => open, ...styles, leaveTo: 'gone' }, h(Own, null))
  host.innerHTML = await renderToString(page(false))
  const dispose = hydrateRoot(host, page(true))
  const el = host.firstElementChild as HTMLElement
  expect(el.style.opacity).toBe('0.4')
  expect(el.className).toBe('own')
  dispose()
})

it('closes and opens as ever afterwards, and `appear` starts from its own hidden state', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout'] })
  const show = signal(true)
  const page = (p: Record<string, unknown>) => h(Fade, p as never, 'text')
  host.innerHTML = await renderToString(page({ show: () => false }))
  const dispose = hydrateRoot(host, page({ show, appear: true }))
  const el = host.firstElementChild as HTMLElement
  expect(el.style.opacity).toBe('0')
  vi.advanceTimersByTime(100)
  expect(el.style.opacity).toBe('1')
  dispose()
  vi.useRealTimers()
})

it('without a page of the server nothing is taken off, also what equals the hidden state', () => {
  const Own = (props: Record<string, unknown>) =>
    h('section', { ref: props.ref, class: 'own gone', style: { opacity: 0 } }, 'text')
  const dispose = mount(h(Transition, { show: () => true, ...styles, leaveTo: 'gone' }, h(Own, null)), host)
  const el = host.firstElementChild as HTMLElement
  expect(el.className).toBe('own gone')
  expect(el.style.opacity).toBe('0')
  dispose()
})
