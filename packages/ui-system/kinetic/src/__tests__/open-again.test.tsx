/** What starts open, is closed and opened again enters like any other: `<Show>` mounts its element on that very change of the stage. */
import { h, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Collapse from '../Collapse'
import { kinetic } from '../index'
import Stagger from '../Stagger'
import Transition from '../Transition'

type Component = (props: Record<string, unknown>) => VNodeChild
const phases = { enter: 'enter', enterTo: 'shown', leave: 'leave', leaveTo: 'gone' }

const classes = (component: unknown): unknown =>
  (component as ReturnType<typeof kinetic>).enterClass({ active: 'enter', to: 'shown' }).leaveClass({ active: 'leave', to: 'gone' })

const forms: Record<string, [component: unknown, props?: Record<string, unknown>]> = {
  "kinetic('div')": [classes(kinetic('div'))],
  "kinetic('div') that stays mounted": [classes(kinetic('div')), { unmount: false }],
  '.stagger()': [classes(kinetic('div').stagger())],
  '.collapse()': [kinetic('div').collapse()],
  Transition: [Transition, phases],
  'Transition that stays mounted': [Transition, { ...phases, unmount: false }],
  Stagger: [Stagger, phases],
  Collapse: [Collapse],
}

let end = (): void => {}
const frames = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60))

/** The browser says that every animation has ended. */
const finish = async (root: HTMLElement): Promise<void> => {
  for (const el of root.querySelectorAll('*')) el.dispatchEvent(new Event('transitionend'))
  await frames()
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(120)
})

afterEach(() => end())

describe.each(Object.entries(forms))('%s', (name, [component, props]) => {
  const told: string[] = []
  const callbacks = Object.fromEntries(['onEnter', 'onAfterEnter', 'onLeave', 'onAfterLeave'].map((key) => [key, () => told.push(key)]))
  const open = async (first: boolean): Promise<[HTMLElement, (next: boolean) => Promise<void>]> => {
    told.length = 0
    const show = signal(first)
    const root = document.body.appendChild(document.createElement('div'))
    const unmount = mount(h(component as Component, { ...props, ...callbacks, show }, h('p', { key: 'p' }, 'content')), root)
    end = () => {
      unmount()
      root.remove()
    }
    await frames()

    return [root, async (next) => (show.set(next), frames())]
  }
  const collapse = /collapse/i.test(name)

  it.each([true, false])('enters again, first shown: %s', async (first) => {
    const [root, set] = await open(first)
    if (!first) {
      await set(true)
      await finish(root)
    }
    await set(false)
    await finish(root)
    told.length = 0
    await set(true)
    const began = told.includes('onEnter')
    const entering = collapse ? (root.firstElementChild as HTMLElement).style.height === '120px' : root.querySelector('.enter.shown') !== null
    expect({ entering, content: root.textContent }).toEqual({ entering: true, content: 'content' })
    await finish(root)
    expect(root.querySelector('.enter, .leave, .gone')).toBeNull()
    if (collapse) expect((root.firstElementChild as HTMLElement).style.height).toBe('auto')
    if (!/stagger/i.test(name)) expect(began).toBe(true)
    expect(told.filter((key) => key === 'onEnter').length).toBeLessThanOrEqual(1)
    if (!/stagger/i.test(name)) expect(told).toEqual(['onEnter', 'onAfterEnter'])
  })
})
