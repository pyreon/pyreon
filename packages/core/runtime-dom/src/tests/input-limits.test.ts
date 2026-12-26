/**
 * What `trackInputLimits()` writes, and when. What a browser makes of it is in
 * `input-value-limits.browser.test.tsx`: happy-dom cuts a value only when it is
 * written, and not again when `max` changes.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { hydrateRoot, mount, trackInputLimits } from '../index'

const ends: (() => void)[] = []

beforeAll(trackInputLimits)

afterEach(() => {
  for (const end of ends.splice(0)) end()
})

function show(type: string, props: Record<string, unknown>, html?: string): HTMLInputElement {
  const box = document.body.appendChild(document.createElement('div'))
  if (html !== undefined) box.innerHTML = html
  const end = html === undefined ? mount(h(type, props), box) : hydrateRoot(box, h(type, props))
  ends.push(() => {
    end()
    box.remove()
  })

  return box.firstElementChild as HTMLInputElement
}

/** The attributes of `el` that `change` writes, in their order. */
function writes(el: Element, change: () => void): (string | null)[] {
  const observer = new MutationObserver(() => {})
  observer.observe(el, { attributes: true })
  change()
  const names = observer.takeRecords().map((record) => record.attributeName)
  observer.disconnect()

  return names
}

/** The user moves the field: its new value, then the event. */
function move(field: HTMLInputElement, value: string, event = 'input'): void {
  field.value = value
  field.dispatchEvent(new Event(event, { bubbles: true }))
}

describe('an <input> with limits', () => {
  it('shows a value that is written before the max that allows it', () => {
    expect(show('input', { type: 'range', value: 150, max: 200 }).value).toBe('150')
    expect(show('input', { type: 'range', value: -5, min: -10 }).value).toBe('-5')
  })

  it('shows the value once its max allows it', () => {
    const max = signal(100)
    const field = show('input', { type: 'range', value: 150, max: () => max() })
    expect(field.value).toBe('100')
    max.set(120)
    expect(field.value).toBe('120')
    max.set(200)
    expect([field.value, field.max]).toEqual(['150', '200'])
  })

  it.each(['input', 'change'])('keeps what the user chose, also when it is what the field showed (%s)', (event) => {
    const max = signal(100)
    const field = show('input', { type: 'range', value: 150, max: () => max() })
    move(field, '100', event)
    max.set(200)
    expect(field.value).toBe('100')
    move(field, '20', event)
    max.set(300)
    expect([field.value, field.max]).toEqual(['20', '300'])
  })

  it('takes the next value of the app after the user has moved it', () => {
    const value = signal<number | null>(150)
    const max = signal(100)
    const field = show('input', { type: 'range', value: () => value(), max: () => max() })
    move(field, '20')
    value.set(180)
    expect(field.value).toBe('100')
    max.set(200)
    expect(field.value).toBe('180')
  })

  it('writes nothing for a value that is taken away', () => {
    const value = signal<string | null>('7')
    const max = signal(5)
    const field = show('input', { type: 'number', value: () => value(), max: () => max() })
    value.set(null)
    max.set(9)
    expect(field.value).toBe('')
  })

  it('reads the value of the attribute again, and keeps what the user chose', () => {
    const max = signal(200)
    const field = show('input', { type: 'range', max: () => max(), defaultValue: '150' })
    expect(field.getAttribute('value')).toBe('150')
    // It shows the value already.
    expect(writes(field, () => max.set(300))).toEqual(['max'])
    move(field, '20')
    expect(writes(field, () => max.set(400))).toEqual(['max', 'value', 'value'])
    expect([field.value, field.getAttribute('value')]).toEqual(['20', '150'])
  })

  it('takes over the field of the server with its value', () => {
    const max = signal(200)
    const html = '<input type="range" value="150" max="200">'
    const field = show('input', { type: 'range', value: 150, max: () => max() }, html)
    max.set(300)
    expect([field.value, field.max]).toEqual(['150', '300'])
  })

  it('gives no value to a file field, which takes none from a script', () => {
    const errors = spyOnErrors()
    const type = signal('text')
    const field = show('input', { value: 'a.txt', type: () => type() })
    expect(field.value).toBe('a.txt')
    type.set('file')
    expect([field.type, field.value]).toEqual(['file', ''])
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it('leaves its other attributes to the usual write', () => {
    const name = signal('a')
    const field = show('input', { type: 'range', value: 150, max: 200, name: () => name() })
    name.set('b')
    expect([field.name, field.value]).toEqual(['b', '150'])
  })

  it.each(['progress', 'div'])('leaves a <%s> alone', (tag) => {
    const max = signal(10)
    const el = show(tag, { max: () => max() })
    // Written by other code: only an <input> has it read again.
    el.setAttribute('value', '5')
    expect(writes(el, () => max.set(20))).toEqual(['max'])
    expect(el.getAttribute('max')).toBe('20')
  })
})
