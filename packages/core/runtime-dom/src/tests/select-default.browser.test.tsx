/**
 * The default of a `<select value>` in real browsers: `form.reset()` goes back to
 * the first value, on a page from the server and on one built in the browser.
 * All cases of the attribute are in `select-default.test.tsx`.
 */
import { For, h, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount, trackSelectOptions } from '@pyreon/runtime-dom'
import { flush } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { ForPicker } from './fixtures/select-late-options.fixture'

trackSelectOptions()

const ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0)) end()
})

function place(start: (el: HTMLElement) => () => void, html = ''): HTMLFormElement {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = html
  const end = start(el)
  ends.push(() => {
    end()
    el.remove()
  })

  return el.querySelector('form')!
}

const show = (view: VNodeChild): HTMLFormElement => place((el) => mount(h('form', null, view), el))
const abc = () => ['a', 'b', 'c'].map((value) => h('option', { value }, value))

/** What the form has after a reset. */
function reset(form: HTMLFormElement): string {
  form.reset()

  return form.querySelector('select')!.value
}

describe('form.reset() and <select value>', () => {
  it('goes back to the first value, not to a later one', () => {
    const value = signal('b')
    const form = show(h('select', { value }, abc()))
    value.set('c')
    expect(form.querySelector('select')!.value).toBe('c')
    expect(reset(form)).toBe('b')
  })

  it('goes back to a number', () => {
    expect(
      reset(show(h('select', { value: 2 }, h('option', { value: 1 }), h('option', { value: 2 })))),
    ).toBe('2')
  })

  it('goes back to an option in a group', () => {
    expect(
      reset(
        show(
          h(
            'select',
            { value: 'b' },
            h('option', { value: 'a' }),
            h('optgroup', { label: 'g' }, h('option', { value: 'b' })),
          ),
        ),
      ),
    ).toBe('b')
  })

  it('goes back to an option that came later', async () => {
    const names = signal(['a'])
    const form = show(
      h(
        'select',
        { value: 'b' },
        h(For, {
          each: names,
          by: (o: string) => o,
          children: (o: string) => h('option', { value: o }, o),
        }),
      ),
    )
    names.set(['a', 'b', 'c'])
    await flush()
    form.querySelector('select')!.value = 'c'
    expect(reset(form)).toBe('b')
  })

  it('goes back to it when the form was set again before the options came', async () => {
    const names = signal<string[]>([])
    const data = signal({ country: 'b', city: '' })
    const options = h(For, {
      each: names,
      by: (o: string) => o,
      children: (o: string) => h('option', { value: o }, o),
    })
    const form = show(h('select', { value: () => data().country }, options))
    data.set({ country: 'b', city: 'x' })
    names.set(['a', 'b', 'c'])
    await flush()
    form.querySelector('select')!.value = 'c'
    expect(reset(form)).toBe('b')
  })

  it('does so in a compiled component', () => {
    expect(
      reset(show(h(ForPicker, { value: signal('b'), options: signal(['a', 'b', 'c']) }))),
    ).toBe('b')
  })

  it('keeps the default of the server, and hydration writes nothing', () => {
    const html =
      '<form><select><option value="a">a</option><option value="b" selected>b</option><option value="c">c</option></select></form>'
    const seen: MutationRecord[] = []
    const observer = new MutationObserver((list) => seen.push(...list))
    ends.push(() => observer.disconnect())
    const form = place((el) => {
      observer.observe(el, { attributes: true, attributeFilter: ['selected'], subtree: true })

      return hydrateRoot(el, h('form', null, h('select', { value: 'c' }, abc())))
    }, html)
    expect([...seen, ...observer.takeRecords()]).toEqual([])
    expect(form.querySelector('select')!.value).toBe('c')
    expect(reset(form)).toBe('b')
    expect(reset(show(h('select', { value: 'c' }, abc())))).toBe('c')
  })
})

/** The attribute says in every browser what the property does. */
describe('an <option selected>', () => {
  it.each([true, false])('selected=%s is the default of its form', (selected) => {
    const form = show(
      h('select', null, h('option', { value: 'a' }), h('option', { value: 'b', selected })),
    )
    const option = form.querySelectorAll('option')[1]!
    expect([option.defaultSelected, option.hasAttribute('selected')]).toEqual([selected, selected])
    form.querySelector('select')!.value = selected ? 'a' : 'b'
    expect(reset(form)).toBe(selected ? 'b' : 'a')
  })
})
