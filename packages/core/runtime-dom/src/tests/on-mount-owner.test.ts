/** An effect that is made in `onMount` belongs to the condition around its component, although the hook runs later (#5537). */
import { type ComponentFn, h, onMount, Show, type VNodeChild } from '@pyreon/core'
import { batch, effect, signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { hydrateRoot, mount } from '../index'

let stop: (() => void) | null = null

afterEach(() => {
  stop?.()
  stop = null
  document.body.innerHTML = ''
})

const user = signal<{ name: string } | null>(null)
const other = signal(0)
let seen: (string | undefined)[] = []

function Row(): VNodeChild {
  onMount(() => {
    effect(() => {
      other()
      seen.push(user()?.name)
    })
  })

  return h('b', null, 'x')
}

const LateRow = (async () => {
  onMount(() => {
    effect(() => {
      other()
      seen.push(user()?.name)
    })
  })
  await Promise.resolve()

  return h('b', null, 'x')
}) as unknown as ComponentFn

/** Every place that shows a component while `user` is there. */
const PLACES: Record<string, (row: ComponentFn) => VNodeChild> = {
  '<Show>': (row) => h('main', null, h(Show, { when: () => user() !== null }, h(row, null))),
  'a condition in an element': (row) => h('main', null, () => (user() ? h(row, null) : null)),
  'a condition on its own': (row) => () => (user() ? h(row, null) : null),
  'a text that becomes a component': (row) => h('main', null, () => (user() ? h(row, null) : 'nobody')),
}

describe('an effect made in onMount ends before it sees the value that removes it', () => {
  const start = { mount, hydrateRoot: (page: VNodeChild, el: Element) => hydrateRoot(el, page) }
  for (const [how, begin] of Object.entries(start)) {
    for (const [name, page] of Object.entries(PLACES)) {
      for (const [kind, row] of Object.entries({ component: Row as ComponentFn, 'async component': LateRow })) {
        it(`${how}(), ${name}, ${kind}`, async () => {
          seen = []
          user.set({ name: 'Ada' })
          stop = begin(page(row), document.body.appendChild(document.createElement('div')))
          await new Promise((done) => setTimeout(done))
          expect(seen).toEqual(['Ada'])
          batch(() => {
            other.update((n) => n + 1)
            user.set(null)
          })
          expect(seen).toEqual(['Ada'])
        })
      }
    }
  }
})
