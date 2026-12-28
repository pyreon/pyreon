// What only a browser decides about props that change after the mount: which clicks a disabled control takes, which option
// a select shows, computed styles, and an animation of an element whose own style changes. The sweep over every prop is
// `live-props.test.ts`.

import { h, type ComponentFn } from '@pyreon/core'
import { signal, type Signal } from '@pyreon/reactivity'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { userEvent } from '@vitest/browser/context'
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

  it('a <Select> shows the option of its value, at the mount and later', () => {
    const options = ['a', 'b', 'c'].map((value) => ({ value, label: value }))
    const value = signal('b')
    const el = show(Select, { options, onChange: () => {} }, { value }) as HTMLSelectElement
    expect(el.value).toBe('b')
    value.set('c')
    expect(el.value).toBe('c')
    unmount()

    // Also when nothing about the value can change.
    expect((show(Select, { options, value: 'b', onChange: () => {} }, {}) as HTMLSelectElement).value).toBe('b')
    unmount()
    expect((show(Select, { options, onChange: () => {} }, { value: (() => 'b') as Signal<string> }) as HTMLSelectElement).value).toBe('b')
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
    ['an object', { opacity: '0.5', transform: 'translateX(7px)' }],
    ['a string', 'opacity: 0.5; transform: translateX(7px)'],
  ])('gets the style back that the app gave it, %s', async (_name, style) => {
    const visible = signal(true)
    const el = show(Transition, { show: () => visible(), duration: 50, name: 'slide-up', style }, {})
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
