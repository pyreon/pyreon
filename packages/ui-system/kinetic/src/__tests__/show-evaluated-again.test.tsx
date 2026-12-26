/**
 * `show={items().length > 0}` is evaluated with every new item. Only a change of
 * the answer starts an animation: content that is shown stays as it is.
 */
import { _rp, ErrorBoundary, h, type VNodeChild } from '@pyreon/core'
import { computed, type Signal, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Collapse from '../Collapse'
import { fade, kinetic } from '../index'
import Stagger from '../Stagger'
import Transition from '../Transition'
import TransitionGroup from '../TransitionGroup'

type Component = (props: Record<string, unknown>) => VNodeChild
const phases = { enter: 'enter', enterTo: 'shown', leave: 'leave', leaveTo: 'gone' }

const classes = <T extends ReturnType<typeof kinetic>>(component: T) =>
  component.enterClass({ active: 'enter', to: 'shown' }).leaveClass({ active: 'leave', to: 'gone' }) as unknown as Component

const forms: Record<string, [component: unknown, props?: Record<string, unknown>]> = {
  "kinetic('div')": [classes(kinetic('div'))],
  'a preset': [kinetic('div').preset(fade)],
  '.stagger()': [classes(kinetic('div').stagger() as never)],
  '.collapse()': [kinetic('div').collapse()],
  Transition: [Transition, phases],
  Stagger: [Stagger, phases],
  Collapse: [Collapse],
}

/** The ways to write `show`. The last is what the compiler makes of `show={count() > 0}`. */
const ways: Record<string, (answer: () => unknown) => unknown> = {
  'an accessor': (answer) => answer,
  'a computed': (answer) => computed(answer),
  'a value in JSX': (answer) => _rp(answer),
}

// happy-dom has no layout, and a collapse opens to the height of its content.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(120)
})

let end = (): void => {}
afterEach(() => end())
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50))

const show = async (component: unknown, props: Record<string, unknown>): Promise<HTMLElement> => {
  const root = document.body.appendChild(document.createElement('div'))
  const unmount = mount(h(component as Component, props, h('p', { key: 'p' }, 'content')), root)
  end = () => {
    unmount()
    root.remove()
  }
  await settled()

  return root
}

const cases = Object.entries(forms).flatMap(([form, [component, props]]) => Object.entries(ways).map(([way, write]) => ({ form, way, component, props, write })))

describe.each(cases)('$form with $way', ({ component, props, write }) => {
  const open = (count: Signal<number>, answer: () => unknown): Promise<HTMLElement> => show(component, { ...props, show: write(answer) })

  it('stays when the condition is evaluated again and is still true', async () => {
    const count = signal(1)
    const root = await open(count, () => count() > 0)
    const page = root.innerHTML
    count.set(2)
    await settled()
    expect(root.innerHTML).toBe(page)
  })

  it('stays when the value is another one that counts as true', async () => {
    const count = signal(1)
    const root = await open(count, () => (count() > 0 ? { count: count() } : null))
    const page = root.innerHTML
    count.set(2)
    await settled()
    expect(root.innerHTML).toBe(page)
  })

  it('stays hidden when the condition is still false', async () => {
    const count = signal(0)
    const root = await open(count, () => count() > 0)
    const page = root.innerHTML
    count.set(-1)
    await settled()
    expect(root.innerHTML).toBe(page)
  })

  it('leaves when it turns false, and turns round when it is true again meanwhile', async () => {
    const count = signal(1)
    const root = await open(count, () => count() > 0)
    const page = root.innerHTML
    count.set(0)
    await settled()
    const leaving = root.innerHTML
    expect(leaving).not.toBe(page)
    count.set(3)
    await settled()
    expect(root.innerHTML).not.toBe(leaving)
    expect(root.textContent).toBe('content')
    expect(root.querySelector('.leave, .gone')).toBeNull()
  })
})

describe.each(Object.entries({ TransitionGroup: [TransitionGroup, phases], '.group()': [classes(kinetic('div').group() as never), {}] } as const))('%s', (_, [component, props]) => {
  it('keeps its items when the list is made again', async () => {
    const count = signal(1)
    const root = document.body.appendChild(document.createElement('div'))
    const unmount = mount(h(component as Component, { ...props }, () => ['a', 'b'].map((key) => h('p', { key, title: `${count()}` }, key))), root)
    end = () => {
      unmount()
      root.remove()
    }
    await settled()
    const items = [...root.querySelectorAll('p')]
    count.set(2)
    await settled()
    expect([...root.querySelectorAll('p')]).toEqual(items)
    expect(root.querySelector('.leave, .gone')).toBeNull()
  })
})

// A computed of the app reports its own error and answers undefined, for `<Show>` too.
describe.each(cases.filter(({ way }) => way !== 'a computed'))('$form with $way that throws at first', ({ component, props, write }) => {
  const user = signal<{ isAdmin: boolean } | null>(null)
  const page = (): VNodeChild => h(component as Component, { ...props, show: write(() => user()!.isAdmin) } as never, h('p', { key: 'p' }, 'secret'))
  const mounted = (what: () => VNodeChild): string => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const root = document.body.appendChild(document.createElement('div'))
    end = () => root.remove()
    const unmount = mount(what() as never, root)
    end = () => {
      unmount()
      root.remove()
    }

    return root.textContent ?? ''
  }

  it('does not show the content', () => {
    expect(mounted(page)).not.toContain('secret')
  })

  it('gives the error to the boundary around it', () => {
    expect(mounted(() => h(ErrorBoundary, { fallback: (error: unknown) => h('i', null, `fallback: ${error}`) } as never, () => page() as never))).toMatch(/^fallback: .*isAdmin/)
  })

  it('ends the answer of the server', async () => {
    await expect(renderToString(page() as never)).rejects.toThrow('isAdmin')
  })
})
