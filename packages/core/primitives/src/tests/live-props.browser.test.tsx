// What only a browser decides about props that change after the mount: which clicks a disabled control takes, which option
// a select shows, computed styles, and an animation of an element whose own style changes. The sweep over every prop is
// `live-props.test.ts`.

import { h, type ComponentFn } from '@pyreon/core'
import { signal, type Signal } from '@pyreon/reactivity'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { userEvent } from 'vitest/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button, Field, Press, Select, Stack, Text, Toggle, Transition } from '../index'

let unmount = (): void => {}

/** The component with one prop that reads `value`, written as the compiler writes it. */
const show = (component: unknown, props: Record<string, unknown>, live: Record<string, Signal<any>>, child: unknown = 'text'): HTMLElement => {
  for (const [name, value] of Object.entries(live)) Object.defineProperty(props, name, { get: value, enumerable: true, configurable: true })
  const page = mountInBrowser(h(component as ComponentFn, props, child as string))
  unmount = page.unmount

  return page.container.firstElementChild as HTMLElement
}

const frames = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

afterEach(() => unmount())

describe('props that change after the mount', () => {
  it.each([
    ['Button', Button],
    ['Press', Press],
  ])('a <%s> takes a click exactly while it is not disabled', async (_name, component) => {
    const disabled = signal(false)
    const onPress = vi.fn()
    const el = show(component, { onPress }, { disabled })

    await userEvent.click(el)
    expect(onPress).toHaveBeenCalledTimes(1)
    disabled.set(true)
    await userEvent.click(el, { force: true })
    expect(onPress).toHaveBeenCalledTimes(1)
    disabled.set(false)
    await userEvent.click(el)
    expect(onPress).toHaveBeenCalledTimes(2)
  })

  it('a <Press> that has the focus keeps it while it is disabled, and takes no key', async () => {
    const disabled = signal(false)
    const onPress = vi.fn()
    const el = show(Press, { onPress }, { disabled })
    el.focus()
    disabled.set(true)
    await userEvent.keyboard('{Enter}')
    expect(onPress).not.toHaveBeenCalled()
    disabled.set(false)
    expect(document.activeElement).toBe(el)
    await userEvent.keyboard('{Enter}')
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('a <Field> keeps its text, its focus and its element when other props change', async () => {
    const placeholder = signal('one')
    const disabled = signal(false)
    const el = show(Field, { value: '', onChangeText: () => {} }, { placeholder, disabled }) as HTMLInputElement
    await userEvent.type(el, 'abc')
    placeholder.set('two')
    expect([el.isConnected, document.activeElement === el, el.value, el.placeholder]).toEqual([true, true, 'abc', 'two'])
    disabled.set(true)
    expect(el.matches(':disabled')).toBe(true)
  })

  it('a <Toggle> cannot be switched while it is disabled', async () => {
    const disabled = signal(true)
    const onChange = vi.fn()
    const el = show(Toggle, { value: false, onChange }, { disabled })
    const input = el.matches('input') ? el : el.querySelector('input')!
    await userEvent.click(input, { force: true })
    expect(onChange).not.toHaveBeenCalled()
    disabled.set(false)
    await userEvent.click(input, { force: true })
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('styles reach the page', () => {
    const size = signal('sm')
    const text = show(Text, {}, { size })
    const small = Number.parseFloat(getComputedStyle(text).fontSize)
    size.set('xl')
    expect(Number.parseFloat(getComputedStyle(text).fontSize)).toBeGreaterThan(small)
    unmount()

    const direction = signal('column')
    const stack = show(Stack, {}, { direction })
    direction.set('row')
    expect(getComputedStyle(stack).flexDirection).toBe('row')
  })
})

describe('a <Select> shows the option of its value', () => {
  const list = ['a', 'b', 'c'].map((value) => ({ value, label: value }))
  const onChange = (): void => {}
  const chosen = (el: HTMLElement): string => (el as HTMLSelectElement).value

  it('when nothing can change', () => {
    expect(chosen(show(Select, { options: list, value: 'b', onChange }, {}))).toBe('b')
  })

  it('at the mount and later', () => {
    const value = signal('b')
    const el = show(Select, { options: list, onChange }, { value })
    expect(chosen(el)).toBe('b')
    value.set('c')
    expect(chosen(el)).toBe('c')
    value.set('none')
    expect(chosen(el)).toBe('')
  })

  it('when the options come after the value, and when they change', () => {
    const options = signal<typeof list>([])
    const el = show(Select, { value: 'b', onChange }, { options })
    expect(chosen(el)).toBe('')
    options.set(list)
    expect(chosen(el)).toBe('b')
    options.set([{ value: 'z', label: 'z' }, ...list])
    expect(chosen(el)).toBe('b')
    options.set(list.slice(2))
    expect(chosen(el)).toBe('')
    options.set(list.toReversed())
    expect(chosen(el)).toBe('b')
  })

  it('after hydration', () => {
    const value = signal('b')
    const page = () => h(Select, Object.defineProperty({ options: list, onChange } as never, 'value', { get: value, enumerable: true }))
    const root = document.body.appendChild(document.createElement('div'))
    // What `renderToString` gives for this page, without the style. It does not run in a browser.
    root.innerHTML = '<select><option value="" disabled></option><option value="a">a</option><option value="b" selected>b</option><option value="c">c</option></select>'
    const el = root.firstElementChild as HTMLElement
    expect(chosen(el)).toBe('b')
    unmount = hydrateRoot(root, page())
    expect([root.firstElementChild === el, chosen(el)]).toEqual([true, 'b'])
    value.set('c')
    expect(chosen(el)).toBe('c')
    root.remove()
  })
})

describe('a <Transition> whose own style changes', () => {
  it('stays hidden, and shows the new style when it appears', async () => {
    const visible = signal(false)
    const translateX = signal(10)
    const el = show(Transition, { show: () => visible(), duration: 50, name: 'scale' }, { translateX })
    translateX.set(20)
    expect(getComputedStyle(el).display).toBe('none')

    visible.set(true)
    await frames(200)
    expect(getComputedStyle(el).display).toBe('block')
    expect(getComputedStyle(el).transform).toBe('matrix(1, 0, 0, 1, 20, 0)')

    // Shown: it follows at once, and nothing of the animation is left.
    translateX.set(30)
    expect(getComputedStyle(el).transform).toBe('matrix(1, 0, 0, 1, 30, 0)')
    expect(el.style.transitionDuration).toBe('')
  })

  it.each([
    ['an object', { style: { opacity: '0.5', transform: 'translateX(7px)' } }],
    ['a string', { style: 'opacity: 0.5; transform: translateX(7px)' }],
    ['a transform prop', { style: { opacity: '0.5' }, translateX: 7 }],
  ])('gets the style back that the app gave it, %s', async (_name, props) => {
    const visible = signal(true)
    const el = show(Transition, { show: () => visible(), duration: 50, name: 'slide-up', ...props }, {})
    const seen = () => [getComputedStyle(el).display, getComputedStyle(el).opacity, getComputedStyle(el).transform]
    const shown = seen()
    expect(shown).toEqual(['block', '0.5', 'matrix(1, 0, 0, 1, 7, 0)'])

    visible.set(false)
    await frames(200)
    expect(getComputedStyle(el).display).toBe('none')
    visible.set(true)
    await frames(200)
    expect(seen()).toEqual(shown)
  })
})
