/**
 * `<Async>` in real Chromium, compiled through the REAL transform
 * (`fixtures/async-content.fixture.tsx`): a person types into a row while new
 * data arrives, a reload fails, and the list empties.
 */
import { h, type AsyncLike } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import { mount } from '../index'
import { Greeting, Todos, type Row } from './fixtures/async-content.fixture'

interface State<T> {
  pending?: boolean
  error?: unknown
  data?: T | undefined
}

function source<T>(initial: State<T>) {
  const state = signal(initial)
  const of: AsyncLike<T> = {
    pending: () => state().pending === true,
    error: () => state().error,
    data: () => state().data,
  }

  return { of, set: (next: State<T>) => state.set(next) }
}

function show(vnode: ReturnType<typeof h>) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const dispose = mount(vnode, root)

  return {
    root,
    done: () => {
      dispose()
      root.remove()
    },
  }
}

const row = (id: number, title: string): Row => ({ id, title })

describe('<Async> content in a real browser (compiled)', () => {
  it('a focused, half-typed input survives new data and a failed reload', () => {
    const { of, set } = source<Row[]>({ data: [row(1, 'one')] })
    const { root, done } = show(h(Todos, { rows: of }))
    const input = root.querySelector('input')!
    input.focus()
    document.execCommand('insertText', false, 'half typed')
    input.setSelectionRange(4, 4)

    set({ data: [row(2, 'two'), row(1, 'one')] })
    expect(root.querySelectorAll('input')).toHaveLength(2)
    expect(root.querySelector('h1')!.textContent).toBe('two')
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('half typed')
    expect(input.selectionStart).toBe(4)

    set({ data: [row(2, 'two'), row(1, 'one')], error: 'offline' })
    expect(root.querySelector('.error')).toBeNull()
    expect(document.activeElement).toBe(input)
    done()
  })

  it('the list empties and fills again: no read of a row that is gone', () => {
    const { of, set } = source<Row[]>({ data: [row(1, 'one')] })
    const { root, done } = show(h(Todos, { rows: of }))
    set({ data: [] })
    expect(root.querySelector('main')!.textContent).toBe('none')
    set({ data: [row(3, 'three')] })
    expect(root.querySelector('h1')!.textContent).toBe('three')
    set({ error: 'offline' })
    expect(root.querySelector('main')!.textContent).toBe('failed')
    done()
  })

  it('two sources: shown together, each updates its own text', () => {
    const rows = source<Row[]>({ pending: true })
    const name = source<string>({ data: 'Ada' })
    const { root, done } = show(h(Greeting, { rows: rows.of, name: name.of }))
    expect(root.textContent).toBe('loading')
    rows.set({ data: [row(1, 'one')] })
    const greeting = root.querySelector('.greeting')!
    expect(greeting.textContent).toBe('Ada: 1')
    name.set({ data: 'Grace' })
    rows.set({ data: [] })
    expect(greeting.textContent).toBe('Grace: 0')
    expect(root.querySelector('.greeting')).toBe(greeting)
    done()
  })
})
