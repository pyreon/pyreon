/**
 * The class of a component is always the CURRENT generated names and then the
 * CURRENT class of the caller, whichever of the two changed last, or both at
 * once. Each step is compared with the class of a fresh render in that state.
 */
import { _rp, type ComponentFn, cx, h, mergeProps, Show, splitProps, type VNodeChild } from '@pyreon/core'
import { Element as Layout } from '@pyreon/elements'
import { kinetic } from '@pyreon/kinetic'
import { batch, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { styled } from '@pyreon/styler'
import { PyreonUI } from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import { afterEach, describe, expect, it } from 'vitest'
import { Button, Card } from '../index'

type Mode = 'light' | 'dark'
type Props = Record<string, unknown>

const page = (vnode: VNodeChild, mode: unknown = 'light') => h(PyreonUI as never, { theme, mode } as never, vnode)

let cleanups: (() => void)[] = []

afterEach(() => {
  for (const c of cleanups) c()
  cleanups = []
})

const render = (vnode: VNodeChild): HTMLElement => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const dispose = mount(vnode, root)
  cleanups.push(() => {
    dispose()
    root.remove()
  })

  return root
}

const classIn = (root: HTMLElement) => root.querySelector('[data-t]')!.getAttribute('class')

// The style accessor is what rocketstyle hands to the styled element.
const css = (p: Props) => ((p.$rocketstyle as { color?: string }).color ? `color: ${(p.$rocketstyle as Props).color};` : '')
const Tag = styled('div')`${css}`
const Own: ComponentFn<Props> = (props) => h('div', { 'data-t': '', ref: props.ref, class: _rp(() => cx(['own', props.class as string])) } as never)
/** Components that use the class, but do not put the `ref` they get on the element with it. */
const withoutRef = (props: Props) => splitProps(props, ['ref'])[1]
const Inner = styled('div')`margin: 0;`

const elsewhere: Record<string, ComponentFn<Props>> = {
  'a `ref` of its own': (props) => h('div', mergeProps(withoutRef(props), { ref: () => undefined }) as never),
  'no `ref`': (props) => h('div', withoutRef(props) as never),
  'the `ref` on another element': (props) => h('section', { ref: props.ref } as never, h('div', withoutRef(props) as never)),
  'a `ref` of its own on a styled tag': (props) => h(Inner as never, mergeProps(withoutRef(props), { ref: () => undefined }) as never),
  'no `ref` on a styled tag': (props) => h(Inner as never, withoutRef(props) as never),
  'the `ref` on another element than a styled tag': (props) => h('section', { ref: props.ref } as never, h(Inner as never, withoutRef(props) as never)),
}

const styles = (color: unknown) => ({ $rocketstyle: () => ({ color: typeof color === 'function' ? color() : color }), $rocketstate: () => ({}) })

interface Case {
  first: unknown
  next: unknown
  node: (value: unknown, cls: unknown) => VNodeChild
  /** The value goes into a style accessor of the test, not through a prop. */
  accessor?: true
}

/** The component inside puts both on one element, the wrapper around it keeps the `ref` back. */
const Composed = (Card as unknown as { compose: (hocs: Props) => ComponentFn<Props> }).compose({
  keepsRef: (Comp: ComponentFn<Props>): ComponentFn<Props> => (props) => h(Comp as never, withoutRef(props) as never),
})

/** One component, with the two values of the thing that changes its generated class. */
const cases: Record<string, Case> = {
  'a rocketstyle state': {
    first: 'primary',
    next: 'secondary',
    node: (state, cls) => page(h(Button as never, { state, class: cls, 'data-t': '' } as never, 'x')),
  },
  'the theme mode': {
    first: 'light' satisfies Mode,
    next: 'dark' satisfies Mode,
    node: (mode, cls) => page(h(Card as never, { class: cls, 'data-t': '' } as never, 'x'), mode),
  },
  'a layout prop': {
    first: false,
    next: true,
    node: (block, cls) => page(h(Layout as never, { block, class: cls, 'data-t': '' } as never, 'x')),
  },
  'a styled tag': {
    accessor: true,
    first: 'red',
    next: 'blue',
    node: (color, cls) => h(Tag as never, { ...styles(color), class: cls, 'data-t': '' } as never),
  },
  'a styled tag that starts without CSS': {
    accessor: true,
    first: '',
    next: 'blue',
    node: (color, cls) => h(Tag as never, { ...styles(color), class: cls, 'data-t': '' } as never),
  },
  'a component that adds its own class': {
    accessor: true,
    first: 'red',
    next: 'blue',
    node: (color, cls) => h(styled(Own as never)`${css}` as never, { ...styles(color), class: cls } as never),
  },
  'a component composed with a wrapper that drops the `ref`': {
    accessor: true,
    first: 'red',
    next: 'blue',
    node: (color, cls) => page(h(styled(Composed as never)`${css}` as never, { ...styles(color), class: cls, 'data-t': '' } as never, 'x')),
  },
  ...Object.fromEntries(
    Object.entries(elsewhere).map(([name, Comp]): [string, Case] => [
      `a component with ${name}`,
      {
        accessor: true,
        first: 'red',
        next: 'blue',
        node: (color, cls) => h(styled(Comp as never)`${css}` as never, { ...styles(color), class: cls, 'data-t': '' } as never),
      },
    ]),
  ),
}

describe.each(Object.entries(cases))('the class after a change of %s', (_name, { first, next, node, accessor }) => {
  const fresh = (value: unknown, cls: string) => classIn(render(node(value, cls)))

  it.each([true, false])('and of the class of the caller, in every order (live class: %s)', (live) => {
    const value = signal(first)
    const cls = signal('u1')
    const root = render(node(accessor ? value : _rp(() => value() as never), live ? _rp(() => cls()) : 'u1'))
    const now = () => fresh(value.peek(), live ? cls.peek() : 'u1')
    const steps: (() => void)[] = [
      () => value.set(next),
      () => cls.set('u2'),
      () => value.set(first),
      () => cls.set('u3'),
      () =>
        batch(() => {
          value.set(next)
          cls.set('u4')
        }),
      () =>
        batch(() => {
          cls.set('u5')
          value.set(first)
        }),
    ]
    expect(fresh(first, 'u1')).not.toBe(fresh(next, 'u1'))
    expect(classIn(root)).toBe(now())
    for (const step of steps) {
      step()
      expect(classIn(root)).toBe(now())
    }
  })
})

it('a component that adds a live class of its own does not go back to the first generated class', () => {
  const color = signal('red')
  const on = signal(false)
  const Input: ComponentFn<Props> = (props) => h('div', { 'data-t': '', ref: props.ref, class: _rp(() => cx([props.class as string, on() && 'is-on'])) } as never)
  const Styled = styled(Input as never)`${css}`
  const root = render(h(Styled as never, styles(color) as never))
  color.set('blue')
  const blue = classIn(render(h(Styled as never, styles('blue') as never)))
  expect(classIn(root)).toBe(blue)
  on.set(true)
  expect(classIn(root)).toBe(`${blue} is-on`)
})

it('a Button whose `tag` adds a live class of its own does not go back to an earlier state', () => {
  const state = signal('primary')
  const on = signal(false)
  const Link: ComponentFn<Props> = (props) =>
    h('a', mergeProps(props, { class: _rp(() => cx([props.class as string, on() && 'is-on'])) }) as never)
  const node = (value: unknown) => page(h(Button as never, { tag: Link, state: value, 'data-t': '' } as never, 'x'))
  const root = render(node(_rp(() => state())))
  const first = classIn(root)
  state.set('secondary')
  const second = classIn(render(node('secondary')))
  expect(second).not.toBe(first)
  expect(classIn(root)).toBe(second)
  on.set(true)
  expect(classIn(root)).toBe(`${second} is-on`)
})

it('an element that appears later starts with the current class, and follows the next one', () => {
  const color = signal('red')
  const open = signal(false)
  const Late: ComponentFn<Props> = (props) =>
    h(Show, { when: open }, () => h(Tag as never, { $rocketstyle: () => ({ color: 'gold' }), $rocketstate: () => ({}), 'data-t': '', ref: props.ref, class: _rp(() => props.class as string) } as never))
  const Styled = styled(Late as never)`${css}`
  const root = render(h(Styled as never, styles(color) as never))
  const fresh = (c: string) => classIn(render(h(Tag as never, { ...styles('gold'), class: classIn(render(h(Tag as never, { ...styles(c), 'data-t': '' } as never))), 'data-t': '' } as never)))
  color.set('blue')
  open.set(true)
  expect(classIn(root)).toBe(fresh('blue'))
  color.set('green')
  expect(classIn(root)).toBe(fresh('green'))
  open.set(false)
  color.set('red')
  open.set(true)
  expect(classIn(root)).toBe(fresh('red'))
})

/** Components that put the class and the `ref` on one element, each with a value that changes the generated class. */
const swapped: Record<string, (color: unknown, cls: unknown) => VNodeChild> = {
  'a styled tag': (color, cls) => h(Tag as never, { ...styles(color), class: cls, 'data-t': '' } as never),
  'a styled Element': (color, cls) => h(styled(Layout as never)`${css}` as never, { ...styles(color), class: cls, 'data-t': '' } as never),
  Button: (color, cls) => page(h(Button as never, { state: _rp(() => ((color as () => string)() === 'red' ? 'primary' : 'secondary')), class: cls, 'data-t': '' } as never, 'x')),
}

describe.each(Object.entries(swapped))('a class that other code added to %s', (_name, node) => {
  it.each([true, false])('stays when the generated class changes (live class of the caller: %s)', (live) => {
    const color = signal('red')
    const root = render(node(color, live ? _rp(() => 'u1') : 'u1'))
    const el = root.querySelector('[data-t]')!
    const first = el.getAttribute('class')!
    el.classList.add('from-outside')
    color.set('blue')
    const second = el.getAttribute('class')!
    expect(second).toMatch(/^pyr-.* u1 from-outside$/)
    expect(second).not.toBe(`${first} from-outside`)
    color.set('red')
    expect(el.getAttribute('class')).toBe(`${first} from-outside`)
  })
})

// While it leaves, its class rests: the state shows once the leave is cancelled.
it.each([
  ['enters', false],
  ['leaves', true],
])('a state change while the component %s keeps the classes of the transition', (phase, visible) => {
  const show = signal(visible)
  const hover = signal(false)
  const word = signal('u1')
  const button = h(
    Button as never,
    { state: _rp(() => (hover() ? 'secondary' : 'primary')), class: _rp(() => word()), onMouseEnter: () => hover.set(true), 'data-t': '' } as never,
    'x',
  )
  const List = kinetic('div').enterClass({ active: 'is-moving', from: 'is-from' }).leaveClass({ active: 'is-moving', to: 'is-gone' }).stagger()
  const root = render(page(h(List as never, { show, timeoutMs: 10_000 } as never, button)))
  show.set(!visible)
  const el = root.querySelector('[data-t]')!
  const before = el.getAttribute('class')!
  expect(before.split(' ')).toContain('is-moving')
  el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }))
  expect(hover()).toBe(true)
  if (phase === 'leaves') {
    expect(el.getAttribute('class')).toBe(before)
    show.set(true)
    expect(root.querySelector('[data-t]')).toBe(el)
  }
  const after = el.getAttribute('class')!
  const generated = (value: string) => value.split(' ').filter((token) => token.startsWith('pyr-'))
  const others = (value: string) => value.split(' ').filter((token) => !token.startsWith('pyr-'))
  expect(generated(after)).not.toEqual(generated(before))
  // Only the generated name is another one, and a cancelled leave is an enter.
  expect(others(after)).toEqual(phase === 'leaves' ? ['u1', 'is-moving', 'is-from'] : others(before))
})
