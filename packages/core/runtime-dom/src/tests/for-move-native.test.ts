/**
 * A list moves its rows with the `moveBefore` of the browser, where there is
 * one. What that keeps (focus, animations) is in
 * `for-move-preserves-state.browser.test.tsx`.
 */
import { For, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { afterEach, expect, it } from 'vitest'
import { mount } from '../index'

let end: (() => void) | undefined
const box = document.createElement('ul')

afterEach(() => {
  end?.()
  Reflect.deleteProperty(box, 'moveBefore')
  box.remove()
})

function list(move?: (node: Node, before: Node | null) => void) {
  const items = signal([1, 2, 3])
  let moved = 0
  if (move) {
    Object.assign(box, {
      moveBefore: (node: Node, before: Node | null) => {
        moved++
        move(node, before)
      },
    })
  }
  end = mount(h(For<number>, { each: () => items(), by: (n: number) => n, children: (n: number) => h('li', null, String(n)) }), box)
  const nodes = [...box.querySelectorAll('li')]
  items.set([3, 1, 2])

  return { moved, isSame: nodes.every((node) => box.contains(node)), shown: box.textContent }
}

it('moves a row with it', () => {
  document.body.append(box)
  const { moved, ...page } = list((node, before) => box.insertBefore(node, before))
  expect(page).toEqual({ isSame: true, shown: '312' })
  expect(moved).toBeGreaterThan(0)
})

it('moves a row without it when the browser refuses', () => {
  document.body.append(box)
  const { moved, ...page } = list(() => {
    throw new DOMException('refused', 'HierarchyRequestError')
  })
  expect(page).toEqual({ isSame: true, shown: '312' })
  expect(moved).toBeGreaterThan(0)
})

it('does not ask it for a list that is not on the page', () => {
  expect(list((node, before) => box.insertBefore(node, before))).toEqual({ moved: 0, isSame: true, shown: '312' })
})
