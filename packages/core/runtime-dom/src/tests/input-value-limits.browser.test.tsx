/**
 * `<input type="range" value={150} max={200} />` in Chromium. Without its `max`
 * a range ends at 100, so the browser cuts a value that is written first. The
 * order of the attributes must not decide what the field shows, and neither may
 * the order in which their signals change. Once the user changed the field it is
 * the user's, until the app writes again. The compiler turns the handling on
 * with a `trackInputLimits()` call in the fixture's module.
 */
import { h } from '@pyreon/core'
import type { ComponentFn, Props } from '@pyreon/core'
import { batch, signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'
import { MinAndStep, RANGES, Static, Typed } from './fixtures/input-value-limits.fixture'

const stops: (() => void)[] = []

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

/** Mounts `component`, or hydrates `html`, and gives the field. */
function render(component: unknown, props: object, html?: string): HTMLInputElement {
  const container = document.createElement('form')
  document.body.append(container)
  if (html !== undefined) container.innerHTML = html
  const vnode = h(component as ComponentFn, props as Props)
  const stop = html === undefined ? mount(vnode, container) : hydrateRoot(container, vnode)
  stops.push(() => {
    stop()
    container.remove()
  })

  return container.querySelector('input')!
}

/** What a drag does: the new value, then `input`, then `change`. */
function drag(field: HTMLInputElement, value: string): void {
  field.value = value
  for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }))
}

const HTML = '<input value="150" type="range" max="200">'

describe.each(Object.keys(RANGES) as (keyof typeof RANGES)[])('a range, %s', (name) => {
  const isWritten = name !== 'defaultValue'
  const range = (html?: string) => {
    const value = signal(150)
    const max = signal(200)

    return { value, max, field: render(RANGES[name], { value, max }, html) }
  }
  const server = name.startsWith('without') ? HTML : `<p>${HTML}</p>`

  it.each([['mount', undefined], ['hydrate', server]])('%s: shows its value, and form.reset() returns to it', (_, html) => {
    const { field } = range(html)
    expect([field.value, field.getAttribute('value')]).toEqual(['150', '150'])
    drag(field, '20')
    field.form?.reset()
    expect(field.value).toBe('150')
  })

  it.each([['mount', undefined], ['hydrate', server]])('%s: value and max change together, in both orders', (_, html) => {
    const { field, value, max } = range(html)
    batch(() => {
      value.set(290)
      max.set(300)
    })
    expect(field.value).toBe('290')
    batch(() => {
      max.set(500)
      value.set(480)
    })
    expect(field.value).toBe('480')
  })

  it('a max that falls and rises again gives the value back', () => {
    const { field, max } = range()
    max.set(100)
    expect(field.value).toBe('100')
    max.set(120)
    expect(field.value).toBe('120')
    max.set(200)
    expect(field.value).toBe('150')
  })

  it('what the user chose stays, also when it is what the browser had made of the value', () => {
    const { field, max } = range()
    drag(field, '20')
    max.set(300)
    expect(field.value).toBe('20')
    if (!isWritten) return
    const other = range()
    other.max.set(100)
    drag(other.field, '40')
    drag(other.field, '100')
    other.max.set(200)
    expect(other.field.value).toBe('100')
  })

  it('the last value the app wrote is the one that comes back', () => {
    if (!isWritten) return
    const { field, value, max } = range()
    max.set(100)
    value.set(120)
    expect(field.value).toBe('100')
    value.set(60)
    max.set(200)
    expect(field.value).toBe('60')
  })
})

describe('the other limits of a value', () => {
  it('numbers written into the JSX', () => {
    expect(render(Static, {}).value).toBe('150')
  })

  it('min and step', () => {
    const min = signal(-50)
    const step = signal(10)
    const field = render(MinAndStep, { min, step })
    expect(field.value).toBe('-30')
    min.set(-10)
    expect(field.value).toBe('-10')
    min.set(-50)
    expect(field.value).toBe('-30')
    step.set(50)
    expect(['-50', '0']).toContain(field.value)
    step.set(10)
    expect(field.value).toBe('-30')
  })

  it('needs no hint to call trackInputLimits()', async () => {
    const warn = vi.spyOn(console, 'warn')
    expect(render(() => h('input', { value: 150, type: 'range', max: 200 }), {}).value).toBe('150')
    await Promise.resolve()
    expect(warn.mock.calls).toEqual([])
    warn.mockRestore()
  })

  it('a type that cannot hold the value, and back', () => {
    const value = signal<string | undefined>('12a')
    const type = signal('text')
    const field = render(Typed, { value, type })
    type.set('number')
    expect(field.value).toBe('')
    type.set('text')
    expect(field.value).toBe('12a')
    type.set('file')
    expect(field.value).toBe('')
  })

  it('a value that is taken away does not come back', () => {
    const value = signal<string | undefined>('12a')
    const type = signal('text')
    const field = render(Typed, { value, type })
    type.set('number')
    value.set(undefined)
    type.set('text')
    expect(field.value).toBe('')
  })

  it('switching between password and text writes nothing into the field', () => {
    const value = signal<string | undefined>('secret')
    const type = signal('password')
    const field = render(Typed, { value, type })
    const written: string[] = []
    Object.defineProperty(field, 'value', {
      get: () => 'secret',
      set: (text: string) => {
        written.push(text)
      },
    })
    type.set('text')
    expect([field.type, written]).toEqual(['text', []])
  })

  it('a field that took its value at once listens to nothing, and neither does another element', () => {
    const listen = vi.spyOn(HTMLElement.prototype, 'addEventListener')
    const forget = vi.spyOn(HTMLElement.prototype, 'removeEventListener')
    // The waiting listens in the capture phase; the events of the page do not.
    const waits = () => [...listen.mock.calls, ...forget.mock.calls].filter(([, , isCapture]) => isCapture === true).length
    render(Static, {})
    render(() => h('p', null, h('input', null), h('progress', { value: 5, max: 9 }), h('textarea', { value: 'a\r\nb' })), {})
    render(RANGES['by name, value last'], { value: signal(50), max: signal(200) })
    expect(waits()).toBe(0)
    const field = render(RANGES['by name, value last'], { value: signal(250), max: signal(200) })
    expect(waits()).toBe(2)
    // The user's change ends the wait, and both listeners with it.
    field.dispatchEvent(new Event('input'))
    expect(forget.mock.calls.filter(([, , isCapture]) => isCapture === true).length).toBe(2)
    field.dispatchEvent(new Event('change'))
    expect(waits()).toBe(4)
    listen.mockRestore()
    forget.mockRestore()
  })
})
