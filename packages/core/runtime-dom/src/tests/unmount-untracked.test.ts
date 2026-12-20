/**
 * A component's user teardown (`onUnmount`, an `onMount` cleanup, a ref
 * receiving `null`) is not the code of the run that unmounts it. Before, a
 * root disposed inside an effect's run subscribed that effect to whatever
 * those callbacks read, so an unrelated write re-ran it.
 */
import { h, onMount, onUnmount } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '../index'

afterEach(() => {
  document.body.innerHTML = ''
})

const cases = {
  onUnmount: (read: () => void) => () => {
    onUnmount(read)
    return h('p', null, 'x')
  },
  'an onMount cleanup': (read: () => void) => () => {
    onMount(() => read)
    return h('p', null, 'x')
  },
  'a ref receiving null': (read: () => void) => () =>
    h('p', {
      ref: (el: Element | null) => {
        if (el === null) read()
      },
    }),
}

describe('a root disposed inside an effect tears down untracked', () => {
  for (const [name, make] of Object.entries(cases)) {
    it(`${name} that reads a signal does not subscribe the disposing effect`, () => {
      const r = signal(0)
      const go = signal(0)
      const host = document.createElement('div')
      document.body.appendChild(host)
      const dispose = mount(
        h(
          make(() => {
            r()
          }),
          null,
        ),
        host,
      )
      let runs = 0
      effect(() => {
        runs++
        if (go() === 1) dispose()
      })
      go.set(1)
      expect(runs).toBe(2)
      r.set(1)
      expect(runs).toBe(2)
    })
  }
})
