/**
 * Content that leaves stays on the page until its animation ends, and still follows its signals. When it fails there
 * (`show={() => user() !== null}` around `user().name`), the `<ErrorBoundary>` around it does not replace the page.
 */
import { type ComponentFn, ErrorBoundary, h } from '@pyreon/core'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Collapse from '../Collapse'
import kinetic from '../kinetic'
import { fade } from '../presets'
import Transition from '../Transition'

const told = vi.fn()
let host: HTMLElement
let stop = (): void => {}

beforeEach(() => {
  told.mockReset()
  setErrorHandler(told)
  host = document.body.appendChild(document.createElement('div'))
})

afterEach(() => {
  stop()
  setErrorHandler(undefined as never)
  host.remove()
})

describe.each([
  ['<Transition>', Transition],
  ['<Collapse>', Collapse],
  ['kinetic("div")', kinetic('div').preset(fade)],
  ['kinetic("div").collapse()', kinetic('div').collapse()],
] as unknown as [string, ComponentFn<{ show: () => boolean }>][])('%s', (_, Animated) => {
  const user = signal<{ name: string } | null>(null)
  const shown = signal(true)
  const start = (show: () => boolean): void => {
    user.set({ name: 'Ann' })
    const page = h(Animated, { show }, h('p', null, () => user()!.name))
    stop = mount(h(ErrorBoundary, { fallback: () => h('b', null, 'failed') }, page), host)
    expect(host.querySelector('p')?.textContent).toBe('Ann')
  }

  it('what fails while it leaves goes to the handler, and the page stays', () => {
    start(() => user() !== null)
    user.set(null)
    expect(host.querySelector('b')).toBeNull()
    expect(told).toHaveBeenCalledOnce()
  })

  it('what fails while it is shown, also again, goes to the boundary', () => {
    start(shown)
    shown.set(false)
    shown.set(true)
    user.set(null)
    expect(host.querySelector('b')?.textContent).toBe('failed')
    expect(told).not.toHaveBeenCalled()
  })
})
