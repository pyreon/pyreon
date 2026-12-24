/**
 * An element inside `<Transition>` or `<TransitionGroup>` keeps the `ref` it was
 * written with. Both need the element themselves and put their own ref on it;
 * that one used to REPLACE the child's, which then never ran.
 */
import { createRef, h } from '@pyreon/core'
import type { ComponentFn, Props } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { mount, Transition, TransitionGroup } from '../index'

const container = document.createElement('div')
const stops: (() => void)[] = []

const render = (component: unknown, props: Record<string, unknown>, ...children: unknown[]) => {
  document.body.append(container)
  const stop = mount(h(component as ComponentFn, props as Props, ...(children as never[])), container)
  stops.push(stop)

  return stop
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  container.remove()
})

describe('the own ref of an animated element', () => {
  it('<Transition>: a callback and an object ref get the element, then null', () => {
    const seen: (string | null)[] = []
    const callback = (el: Element | null) => seen.push(el?.tagName ?? null)
    render(Transition, { show: () => true }, h('p', { ref: callback } as Props, 'x'))()
    expect(seen).toEqual(['P', null])

    const object = createRef<Element>()
    const stop = render(Transition, { show: () => true }, h('p', { ref: object } as Props, 'x'))
    expect(object.current).toBe(container.querySelector('p'))
    stop()
    expect(object.current).toBeNull()
  })

  it('<Transition> still finds the element it animates', () => {
    const show = signal(true)
    render(Transition, { show: () => show() }, h('p', { ref: () => {} } as Props, 'x'))
    show.set(false)
    expect(container.querySelector('p')?.className).toBe('pyreon-leave-from pyreon-leave-active')
  })

  it('<TransitionGroup>: each item', () => {
    const seen: string[] = []
    const items = signal(['a', 'b'])
    const stop = render(TransitionGroup, {
      items: () => items(),
      keyFn: (item: string) => item,
      render: (item: string) => h('li', { ref: (el: Element | null) => seen.push(`${item} ${el === null ? 'null' : el.tagName}`) } as Props, item),
    })
    expect(seen).toEqual(['a LI', 'b LI'])
    stop()
    expect(seen.slice(2).sort()).toEqual(['a null', 'b null'])
  })
})
