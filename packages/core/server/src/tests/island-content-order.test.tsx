// @vitest-environment happy-dom
/**
 * Content waits for the condition around it (C26 in `@pyreon/reactivity`'s
 * contract suite) inside hydrated islands too: each island is hydrated on its
 * own, later than the others, and they share a signal through a module.
 */
import { Show, h, onUnmount } from '@pyreon/core'
import { computed, effect, signal } from '@pyreon/reactivity'
import { afterEach, expect, it, vi } from 'vitest'
import { hydrateIslands } from '../client'

const user = signal<{ name: string } | null>({ name: 'Ann' })
const signedIn = computed(() => user() !== null)
const seen: string[] = []

const Name = (props: { island: string }) => {
  effect(() => void seen.push(`${props.island} ${user()?.name ?? 'BAD'}`))
  onUnmount(() => seen.push(`${props.island} end`))

  return h('b', null, () => user()!.name)
}

const island = (name: string) => () =>
  h('div', null, h(Show, { when: () => signedIn(), fallback: h('i', null, 'out') }, h(Name, { island: name })))

const marker = (component: string, hydrate: string) => {
  const el = document.createElement('pyreon-island')
  el.setAttribute('data-component', component)
  el.setAttribute('data-props', '{}')
  el.setAttribute('data-hydrate', hydrate)
  el.innerHTML = '<div><b>Ann</b></div>'
  document.body.appendChild(el)

  return el
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

it('two islands that share a signal: signing out runs the content of neither', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const [first, second] = [marker('First', 'load'), marker('Second', 'idle')]
  const stop = hydrateIslands({
    First: async () => ({ default: island('first') }),
    Second: async () => ({ default: island('second') }),
  })
  await vi.waitFor(() => expect(seen).toEqual(expect.arrayContaining(['first Ann', 'second Ann'])))
  user.set({ name: 'Bob' })
  expect(first.querySelector('b')?.textContent).toBe('Bob')
  expect(second.querySelector('b')?.textContent).toBe('Bob')
  seen.length = 0
  user.set(null)
  expect(seen).toEqual(['first end', 'second end'])
  expect(first.textContent).toBe('out')
  expect(second.textContent).toBe('out')
  expect(errors).not.toHaveBeenCalled()
  stop()
})
