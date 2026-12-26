/**
 * A button of ours in an app that is written for React or Preact: it is on the page and calls the handler of the last
 * render, whoever made it, the app or one of our components, and however its props were written.
 */
import attrs from '@pyreon/attrs'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h, mergeProps, splitProps } from '@pyreon/core'
import { Element } from '@pyreon/elements'
import { useState as preactState } from '@pyreon/preact-compat/hooks'
import { jsx as preactJsx } from '@pyreon/preact-compat/jsx-runtime'
import { useState as reactState } from '@pyreon/react-compat'
import { jsx as reactJsx } from '@pyreon/react-compat/jsx-runtime'
import { mount } from '@pyreon/runtime-dom'
import { styled } from '@pyreon/styler'
import { PyreonUI } from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IconButton, PasswordInput } from '../index'

type Props = Record<string, unknown>
type Make = (type: unknown, props: Props) => VNodeChild
type Handler = () => void

const ours = h as unknown as (type: unknown, props: Props, ...children: VNodeChild[]) => VNodeChild
const Button = attrs({ name: 'Button', component: Element }).attrs({ tag: 'button' })
const Box = attrs({ name: 'Box', component: Element }).attrs({ tag: 'section' })
const rest = (props: Props): Props => splitProps(props, ['zz'])[1]
const OwnHost = (props: Props) => ours('button', rest(props))

const buttons: Record<string, [type: unknown, props?: Props]> = {
  Element: [Element, { tag: 'button' }],
  'attrs()': [Button],
  'styled()': [styled(Element as ComponentFn)`color: red;`, { tag: 'button' }],
  'a component that passes its props on': [(props: Props) => ours(Element, mergeProps({ tag: 'button' }, rest(props)))],
  'one that passes them on twice': [(props: Props) => ours(OwnHost, rest(props))],
  IconButton: [IconButton],
}

/** How a handler gets into the props. */
const written: Record<string, (props: Props, onClick: Handler) => Props> = {
  plain: (props, onClick) => ({ ...props, onClick }),
  'a getter': (props, onClick) =>
    Object.defineProperty({ ...props }, 'onClick', { get: () => onClick, enumerable: true, configurable: true }),
  frozen: (props, onClick) => Object.freeze({ ...props, onClick }),
}

const layers: [string, Make, typeof reactState][] = [
  ['React', reactJsx as Make, reactState],
  ['Preact', preactJsx as Make, preactState as typeof reactState],
]

describe.each(layers)('in a %s app', (_, jsx, useState) => {
  let box: HTMLElement
  let errors: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    box = document.body.appendChild(document.createElement('div'))
    errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    errors.mockRestore()
    box.remove()
  })

  const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))
  /** What a click gives after the first render, and after the next one. And the errors, if there are some. */
  async function clicks(view: (onClick: Handler) => VNodeChild): Promise<string[]> {
    const log: string[] = []
    let set: (n: number) => void = () => {}
    const App = (): VNodeChild => {
      const [n, setN] = useState(0)
      set = setN

      return jsx(PyreonUI, { theme, children: view(() => log.push(`click ${n}`)) })
    }
    const end = mount(jsx(App, {}), box)
    for (const n of [0, 1]) {
      if (n) set(n)
      await settled()
      box.querySelector('button')!.click()
    }
    end()

    return [...log, ...errors.mock.calls.map(String)]
  }

  describe.each(Object.entries(buttons))('%s', (_name, [type, props]) => {
    it.each<[string, (onClick: Handler) => VNodeChild]>([
      ['by the app', (onClick) => jsx(Box, { children: jsx(type, { ...props, onClick, children: 'go' }) })],
      ['by the app, with a text', (onClick) => jsx(Box, { children: ['a', jsx(type, { ...props, onClick, children: 'go' })] })],
      ...['section', Box].flatMap((Outer): [string, (on: Handler) => VNodeChild][] => {
        const make = (...before: string[]) => (p: Props) =>
          ours(Outer, {}, ...before, ours(type, { ...props, onClick: () => (p.on as Handler)() }, 'go'))
        const [Alone, Beside] = [make(), make('a')]
        const where = typeof Outer === 'string' ? 'an element' : 'a component'

        return [
          [`by one of ours in ${where}`, (on) => jsx(Alone, { on })],
          [`by one of ours in ${where}, with a text`, (on) => jsx(Beside, { on })],
        ]
      }),
    ])('made %s', async (_how, view) => {
      expect(await clicks(view)).toEqual(['click 0', 'click 1'])
    })
  })

  describe.each(Object.entries(written))('a handler that is %s', (_how, write) => {
    it.each<[string, unknown]>([
      ['Element', Element],
      ['attrs()', Button],
      ['a component that spreads its props', (props: Props) => ours('button', props)],
    ])('%s', async (_name, type) => {
      const base = { tag: 'button', children: 'go' }
      const Outer = (p: Props) => ours('section', {}, ours(type, write(base, () => (p.on as Handler)())))
      expect(await clicks((on) => jsx(type, write(base, on)))).toEqual(['click 0', 'click 1'])
      expect(await clicks((on) => jsx(Outer, { on }))).toEqual(['click 0', 'click 1'])
    })
  })

  it('PasswordInput has its button, which shows the password', async () => {
    const App = () => jsx(PyreonUI, { theme, children: jsx(PasswordInput, {}) })
    const end = mount(jsx(App, {}), box)
    await settled()
    expect(box.querySelector('input')!.type).toBe('password')
    box.querySelector('button')!.click()
    await settled()
    expect(box.querySelector('input')!.type).toBe('text')
    expect(errors).not.toHaveBeenCalled()
    end()
  })
})
