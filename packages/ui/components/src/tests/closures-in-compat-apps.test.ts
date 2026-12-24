/**
 * A function that a render makes knows the state of that render. In an app that is written for React or Preact, what one
 * of our components shows with it is the last render's, also when the component calls it only while it is set up.
 */
import type { VNodeChild } from '@pyreon/core'
import { Col } from '@pyreon/coolgrid'
import { Overlay } from '@pyreon/elements'
import { useState as preactState } from '@pyreon/preact-compat/hooks'
import { jsx as preactJsx } from '@pyreon/preact-compat/jsx-runtime'
import { useState as reactState } from '@pyreon/react-compat'
import { jsx as reactJsx } from '@pyreon/react-compat/jsx-runtime'
import { mount } from '@pyreon/runtime-dom'
import { PyreonUI } from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GridCol, PasswordInput, RingProgress } from '../index'

type Props = Record<string, unknown>
type Make = (type: unknown, props: Props) => VNodeChild

const layers: [string, Make, typeof reactState][] = [
  ['React', reactJsx as Make, reactState],
  ['Preact', preactJsx as Make, preactState as typeof reactState],
]

describe.each(layers)('in a %s app', (_, jsx, useState) => {
  let box: HTMLElement
  let set: (n: number) => void
  let clicked: number[]

  beforeEach(() => {
    box = document.body.appendChild(document.createElement('div'))
    clicked = []
  })
  afterEach(() => box.remove())

  const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))
  async function show(view: (n: number) => VNodeChild): Promise<() => void> {
    const App = (): VNodeChild => {
      const [n, setN] = useState(0)
      set = setN

      return jsx(PyreonUI, { theme, children: view(n) })
    }
    const end = mount(jsx(App, {}), box)
    await settled()

    return end
  }
  const go = (n: number): { onClick: () => void; children: string } => ({
    onClick: () => void clicked.push(n),
    children: `render ${n}`,
  })

  it('the trigger of an Overlay', async () => {
    const trigger = (n: number) => (p: Props) => jsx('button', { ref: p.ref, ...go(n) })
    const end = await show((n) => jsx(Overlay, { openOn: 'manual', trigger: trigger(n), children: 'content' }))
    for (const n of [0, 1, 3]) {
      if (n) set(n)
      await settled()
      expect(box.querySelector('button')!.textContent).toBe(`render ${n}`)
      box.querySelector('button')!.click()
    }
    expect(clicked).toEqual([0, 1, 3])
    end()
  })

  it.each<[string, unknown, string]>([
    ['component of Col', Col, 'component'],
    ['component of GridCol', GridCol, 'component'],
    ['as of PasswordInput', PasswordInput, 'as'],
    ['as of RingProgress', RingProgress, 'as'],
  ])('%s', async (_name, type, prop) => {
    // A component written in the body of another one, as an app does it.
    const own = (n: number) => () => jsx('button', { ...go(n), id: 'own' })
    const end = await show((n) => jsx(type, { value: 1, [prop]: own(n) }))
    for (const n of [0, 1, 3]) {
      if (n) set(n)
      await settled()
      const button = box.querySelector<HTMLElement>('#own')!
      expect(button.textContent).toBe(`render ${n}`)
      button.click()
    }
    expect(clicked).toEqual([0, 1, 3])
    end()
  })
})
