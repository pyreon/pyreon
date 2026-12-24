/** Elements and events of a React app with a real browser: what happy-dom does not have, or answers differently. */
import type { VNodeChild } from '@pyreon/core'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { type ChangeEvent, createElement as h, type MouseEvent, type SyntheticEvent, useState } from './index'

let unmount = () => {}
let log: unknown[] = []

const show = (view: VNodeChild) => {
  log = []
  unmount = mountInBrowser(h(() => view)).unmount
}

const find = (selector: string) => document.querySelector<HTMLElement>(selector)!
const type = (e: SyntheticEvent) => void log.push(e.type)

afterEach(() => unmount())

describe('elements of a React app (real Chromium)', () => {
  it('SVG attributes have a dash or not, as SVG spells them', () => {
    show(
      h('svg', { viewBox: '0 0 9 9' }, h('path', { strokeWidth: 2, clipPath: 'none', pathLength: 1, markerEnd: 'none' })),
    )
    expect(document.querySelector('svg')?.outerHTML).toBe(
      '<svg viewBox="0 0 9 9"><path stroke-width="2" clip-path="none" pathLength="1" marker-end="none"></path></svg>',
    )
  })

  it.each(['value', 'defaultValue'])('a number as the %s of a select chooses the option with that text', (key) => {
    show(h('select', { [key]: 2 }, ...[1, 2, 3].map((value) => h('option', { key: value, value }, `no ${value}`))))
    expect((find('select') as HTMLSelectElement).value).toBe('2')
  })

  it('a number as the value of a textarea or a button becomes its text', () => {
    show(h('form', null, h('textarea', { value: 3, onChange: type }), h('button', { type: 'submit', value: 4 }, 'send')))
    expect((find('textarea') as HTMLTextAreaElement).value).toBe('3')
    expect((find('button') as HTMLButtonElement).value).toBe('4')
  })

  it('an event has its data, and the event of the browser', async () => {
    let event!: MouseEvent<HTMLElement>
    show(h('button', { onClick: (e: MouseEvent<HTMLElement>) => (event = e) }, 'press'))
    await userEvent.click(find('button'), { modifiers: ['Shift'], position: { x: 3, y: 4 } })
    expect(event.nativeEvent).toBeInstanceOf(PointerEvent)
    expect({ ...event }).toMatchObject({ type: 'click', button: 0, shiftKey: true, isTrusted: true })
    expect(event.getModifierState('Shift')).toBe(true)
    expect([event.offsetX, event.offsetY]).toEqual([event.nativeEvent.offsetX, event.nativeEvent.offsetY])
  })

  it('an element hears of the focus and the changes inside it', async () => {
    show(
      h('form', { onChange: type, onFocus: type, onBlur: type },
        h('input', { id: 'text' }),
        h('input', { id: 'box', type: 'checkbox' }),
        h('select', { id: 'list' }, h('option', null, 'a'), h('option', null, 'b'))),
    )
    await userEvent.type(find('#text'), 'ab')
    await userEvent.click(find('#box'))
    await userEvent.selectOptions(find('#list'), 'b')
    expect(log.filter((entry) => entry === 'change')).toHaveLength(4)
    expect(log.slice(0, 5)).toEqual(['focus', 'change', 'change', 'blur', 'focus'])
  })

  it('the text cursor stays where it is typed, and a text that is refused goes again', async () => {
    const App = () => {
      const [value, set] = useState('13')

      return h('form', { onChange: (e: ChangeEvent<HTMLInputElement>) => void (/^\d*$/.test(e.target.value) && set(e.target.value)) },
        h('input', { value }))
    }
    show(h(App))
    const field = find('input') as HTMLInputElement
    field.focus()
    field.setSelectionRange(1, 1)
    await userEvent.keyboard('2')
    expect([field.value, field.selectionStart]).toEqual(['123', 2])
    await userEvent.keyboard('x')
    expect(field.value).toBe('123')
  })

  it.each([true, false])('an onChange around a box runs after its own, which takes the click or not (%s)', async (takes) => {
    const App = () => {
      const [on, set] = useState(false)
      const change = (who: string) => (e: ChangeEvent<HTMLInputElement>) => void log.push(`${who} ${e.target.checked}`)

      return h('fieldset', { onChange: change('fieldset') },
        h('input', {
          type: 'checkbox',
          checked: on,
          onChange: (e: ChangeEvent<HTMLInputElement>) => {
            change('box')(e)
            if (takes) set(e.target.checked)
          },
        }))
    }
    show(h(App))
    await userEvent.click(find('input'))
    expect(log).toEqual(['box true', 'fieldset true'])
    await expect.poll(() => (find('input') as HTMLInputElement).checked).toBe(takes)
  })

  it('the pointer enters and leaves an element once', async () => {
    show(
      h('div', null,
        h('p', { id: 'in', onMouseEnter: type, onMouseLeave: type }, h('b', { id: 'deep' }, 'x')),
        h('p', { id: 'out' }, 'y')),
    )
    await userEvent.hover(find('#in'))
    await userEvent.hover(find('#deep'))
    await userEvent.hover(find('#out'))
    expect(log).toEqual(['mouseenter', 'mouseleave'])
  })

  it('autoFocus takes the focus each time a dialog opens', async () => {
    const App = () => {
      const [open, setOpen] = useState(false)

      return h('div', null,
        h('button', { onClick: () => setOpen(!open) }, 'dialog'),
        open && h('input', { autoFocus: true }))
    }
    show(h(App))
    for (const _ of [1, 2]) {
      await userEvent.click(find('button'))
      expect(document.activeElement).toBe(find('input'))
      await userEvent.click(find('button'))
      expect(find('input')).toBeNull()
    }
  })
})
