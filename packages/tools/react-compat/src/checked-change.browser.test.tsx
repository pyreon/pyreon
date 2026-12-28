/**
 * `onChange` of a controlled checkbox or radio, with real clicks and keys.
 *
 * The browser fires `click`, then `input` and `change`. React runs `onChange`
 * from the click, after every `onClick` up the tree. A state change in one of
 * those `onClick` renders before the browser gets to `input`, so a layer that
 * waits for `input` finds the old `checked` and the click is lost.
 */
import type { VNodeChild } from '@pyreon/core'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { useState } from './index'
import { jsx, jsxs } from './jsx-runtime'

type BoxEvent = Event & { target: HTMLInputElement; currentTarget: HTMLInputElement }

interface BoxProps {
  /** Who sets state in an `onClick`: the box itself, or the element around it. */
  renders?: 'box' | 'parent'
  accepts?: boolean
  stops?: boolean
}

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))

const find = <T extends Element = HTMLInputElement>(selector: string) =>
  document.querySelector<T>(selector) as T

const checked = (id: string) => find(`#${id}`).checked
const text = () => find('#text').textContent

let log: string[] = []
let unmount = () => {}

const show = (component: (props: never) => VNodeChild, props: object = {}) => {
  unmount = mountInBrowser(jsx(component as never, props as never)).unmount
}

const click = async (id: string) => {
  await userEvent.click(find(`#${id}`))
  await wait()
}

function Box({ renders, accepts = true, stops }: BoxProps): VNodeChild {
  const [on, set] = useState(false)
  const [renderings, render] = useState(0)

  return jsxs('p', {
    onClick: (e: BoxEvent) => {
      log.push(`parent ${e.target.checked}`)
      if (renders === 'parent') render((n: number) => n + 1)
    },
    children: [
      jsx('input', {
        type: 'checkbox',
        id: 'box',
        checked: on,
        onClick: (e: BoxEvent) => {
          log.push(`click ${e.target.checked}`)
          if (renders === 'box') render((n: number) => n + 1)
          if (stops) e.stopPropagation()
        },
        onChange: (e: BoxEvent) => {
          log.push(`change ${e.currentTarget.checked}`)
          if (accepts) set(e.currentTarget.checked)
        },
      }),
      jsx('label', { htmlFor: 'box', id: 'label', children: 'label' }),
      jsx('i', { id: 'text', children: `${on} ${renderings}` }),
    ],
  })
}

function Radios({ renders, accepts = true }: BoxProps): VNodeChild {
  const [value, set] = useState('a')
  const [renderings, render] = useState(0)

  return jsxs('form', {
    onClick: () => {
      if (renders === 'parent') render((n: number) => n + 1)
    },
    children: [
      ...['a', 'b', 'c'].map((name) =>
        jsx(
          'input',
          {
            type: 'radio',
            name: 'letter',
            id: name,
            checked: value === name,
            onChange: () => {
              log.push(name)
              if (accepts) set(name)
            },
          },
          name,
        ),
      ),
      jsx('i', { id: 'text', children: `${value} ${renderings}` }),
    ],
  })
}

const chosen = () => ['a', 'b', 'c'].filter(checked).join()

describe('onChange of a controlled checkbox or radio', () => {
  beforeEach(() => {
    log = []
  })
  afterEach(() => unmount())

  it.each<[string, BoxProps, string, string]>([
    ['nothing else renders', {}, 'true 0', 'false 0'],
    ['its own onClick renders', { renders: 'box' }, 'true 1', 'false 2'],
    ['the onClick of its parent renders', { renders: 'parent' }, 'true 1', 'false 2'],
  ])('a checkbox follows its clicks when %s', async (_name, props, first, second) => {
    show(Box, props)
    await click('box')
    expect([checked('box'), text()]).toEqual([true, first])
    // Every onClick comes first, with the new value, and onChange runs once.
    expect(log).toEqual(['click true', 'parent true', 'change true'])
    await click('box')
    expect([checked('box'), text()]).toEqual([false, second])
  })

  it.each<[string, BoxProps, string]>([
    ['nothing renders', {}, 'true 0'],
    ['the onClick around it renders', { renders: 'parent' }, 'true 2'],
  ])('works through its label when %s', async (_name, props, end) => {
    show(Box, props)
    await click('label')
    expect([checked('box'), text()]).toEqual([true, end])
    expect(log).toEqual(['parent undefined', 'click true', 'parent true', 'change true'])
  })

  it('works with the keyboard and with a click from a script', async () => {
    show(Box, { renders: 'parent' })
    await click('box')
    find('#box').focus()
    await userEvent.keyboard(' ')
    await wait()
    expect(checked('box')).toBe(false)
    log = []
    find('#box').click()
    expect(log).toEqual(['click true', 'parent true', 'change true'])
    await wait()
    expect(checked('box')).toBe(true)
    expect(log).toHaveLength(3)
  })

  it('runs when an onClick stops the event', async () => {
    show(Box, { renders: 'box', stops: true })
    await click('box')
    expect(log).toEqual(['click true', 'change true'])
    expect(checked('box')).toBe(true)
  })

  it.each<[string, BoxProps]>([
    ['nothing renders', {}],
    ['something else renders', { renders: 'parent' }],
  ])('a checkbox stays as the app says when %s', async (_name, props) => {
    show(Box, { ...props, accepts: false })
    for (const _ of [1, 2]) {
      await click('box')
      expect(checked('box')).toBe(false)
    }
    expect(log.filter((entry) => entry === 'change true')).toHaveLength(2)
  })

  it('a checkbox without onChange follows the state its row sets', async () => {
    function Row(): VNodeChild {
      const [on, set] = useState(false)

      return jsx('p', {
        onClick: () => set((was: boolean) => !was),
        children: jsx('input', { type: 'checkbox', id: 'box', checked: on, readOnly: true }),
      })
    }
    show(Row)
    await click('box')
    expect(checked('box')).toBe(true)
    await click('box')
    expect(checked('box')).toBe(false)
  })

  it('a checkbox changes when its state does, also later', async () => {
    function Slow(): VNodeChild {
      const [on, set] = useState(false)
      const later = (e: BoxEvent) => {
        const next = e.currentTarget.checked
        void wait(60).then(() => set(next))
      }

      return jsx('input', { type: 'checkbox', id: 'box', checked: on, onChange: later })
    }
    show(Slow)
    await click('box')
    expect(checked('box')).toBe(false)
    await wait(80)
    expect(checked('box')).toBe(true)
  })

  it.each<[string, BoxProps, string]>([
    ['nothing else renders', {}, 'c 0'],
    ['the onClick of its parent renders', { renders: 'parent' }, 'c 3'],
  ])('a radio group follows its clicks when %s', async (_name, props, end) => {
    show(Radios, props)
    await click('b')
    expect(chosen()).toBe('b')
    // It is chosen already.
    await click('b')
    expect(log).toEqual(['b'])
    await click('c')
    expect(chosen()).toBe('c')
    expect(text()).toBe(end)
    expect(log).toEqual(['b', 'c'])
  })

  it('a radio group follows the arrow keys', async () => {
    show(Radios, { renders: 'parent' })
    find('#a').focus()
    await userEvent.keyboard('{ArrowRight}')
    await wait()
    expect(chosen()).toBe('b')
  })

  it.each<[string, BoxProps]>([
    ['nothing renders', {}],
    ['something else renders', { renders: 'parent' }],
  ])('a radio group stays as the app says when %s', async (_name, props) => {
    show(Radios, { ...props, accepts: false })
    await click('b')
    expect(chosen()).toBe('a')
    await click('c')
    expect(chosen()).toBe('a')
    expect(log).toEqual(['b', 'c'])
  })

  describe.each(['div', 'fieldset', 'form'])('an onChange on the <%s> around the boxes', (tag) => {
    it('chooses a radio', async () => {
      function Plans(): VNodeChild {
        const [plan, set] = useState('a')

        return jsx(tag, {
          onChange: (e: BoxEvent) => {
            log.push(`${e.target.value} ${e.target.checked}`)
            set(e.target.value)
          },
          children: ['a', 'b', 'c'].map((name) =>
            jsx('input', { type: 'radio', name: 'plan', id: name, value: name, checked: plan === name, readOnly: true }, name),
          ),
        })
      }
      show(Plans)
      await click('b')
      expect(chosen()).toBe('b')
      await click('c')
      expect(chosen()).toBe('c')
      expect(log).toEqual(['b true', 'c true'])
    })

    it('reads what was clicked, before a refused click is taken back', async () => {
      function Terms(): VNodeChild {
        return jsx(tag, {
          onChange: (e: BoxEvent) => log.push(`${tag} ${e.target.checked}`),
          children: jsx('input', {
            type: 'checkbox',
            id: 'box',
            checked: false,
            onChange: (e: BoxEvent) => log.push(`box ${e.target.checked}`),
          }),
        })
      }
      show(Terms)
      for (const _ of [1, 2]) {
        await click('box')
        expect(checked('box')).toBe(false)
      }
      expect(log).toEqual(['box true', `${tag} true`, 'box true', `${tag} true`])
    })
  })

  it('another group with the same name in a different form is left alone', async () => {
    show(
      () =>
        [
          jsx(Radios, { accepts: false }),
          jsx('form', {
            children: jsx('input', { type: 'radio', name: 'letter', id: 'other', checked: true }),
          }),
        ] as VNodeChild,
    )
    find('#other').checked = false
    await click('b')
    expect(chosen()).toBe('a')
    expect(checked('other')).toBe(false)
  })

  it('an uncontrolled checkbox keeps what was clicked', async () => {
    const Free = (): VNodeChild =>
      jsx('input', {
        type: 'checkbox',
        id: 'box',
        defaultChecked: true,
        onChange: (e: BoxEvent) => log.push(String(e.currentTarget.checked)),
      })
    show(Free)
    await click('box')
    await click('box')
    await click('box')
    expect(log).toEqual(['false', 'true', 'false'])
    expect(checked('box')).toBe(false)
  })
})
