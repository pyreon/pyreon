/**
 * An update of a `<For>` that throws leaves rows that no key names, or a key without its row. The next update makes
 * all rows again, so the page is right. A `by` that throws has changed nothing yet: the rows stay as they are.
 */
import { For, h } from '@pyreon/core'
import { setErrorHandler, signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../index'

const ends: (() => void)[] = []

beforeEach(() => {
  setErrorHandler(() => {})
})

afterEach(() => {
  for (const end of ends.splice(0).reverse()) end()
  setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
  vi.restoreAllMocks()
})

/** A list whose row throws for `0`, and whose `by` throws for `-1`. */
function list(first: number[]) {
  const rows = signal(first)
  const el = document.createElement('div')
  document.body.append(el)
  ends.push(() => el.remove())
  const by = (x: number): number => {
    if (x < 0) throw new Error('by')

    return x
  }
  const row = (x: number) => {
    if (x === 0) throw new Error('row')

    return h('p', null, h('input', { value: `v${x}` }), String(x))
  }
  ends.push(mount(h(For, { each: rows, by, children: row }), el))
  const shown = (): string[] => [...el.querySelectorAll('p')].map((p) => p.textContent)
  /** The write is right or throws; the page is what counts here. */
  const set = (next: number[]): void => {
    try {
      rows.set(next)
    } catch {
      // Before 0.60 the writer hears the error of the list.
    }
  }

  return { el, shown, set }
}

describe('the update after one that threw', () => {
  it.each([
    ['rows between the others', [1, 2, 3], [1, 4, 0, 5, 2, 3]],
    ['the first row', [1, 2, 3], [0, 1, 2, 3]],
    ['the last row', [1, 2, 3], [1, 2, 3, 0]],
    ['only new rows', [1, 2, 3], [4, 0, 5]],
    ['the first rows of an empty list', [], [4, 0, 5]],
  ])('%s: the list is right', (_what, first, fails) => {
    for (const next of [[1, 2, 3], [3, 5, 1], [], [4]]) {
      const { shown, set } = list(first)
      set(fails)
      set(next)
      expect(shown()).toEqual(next.map(String))
      set([7, 8])
      expect(shown()).toEqual(['7', '8'])
    }
  })

  it('a first build that throws: the next one is right', () => {
    const { shown, set } = list([1, 0, 2])
    set([1, 2, 3])
    expect(shown()).toEqual(['1', '2', '3'])
  })
})

it('a `by` that throws: every row stays, with its focus and what was typed', () => {
  const { el, shown, set } = list([1, 2, 3])
  const before = [...el.querySelectorAll('p')]
  const input = before[1]!.querySelector('input')!
  input.focus()
  input.value = 'typed'
  set([1, 2, -1, 3])
  expect([...el.querySelectorAll('p')]).toEqual(before)
  set([3, 2, 1])
  expect(shown()).toEqual(['3', '2', '1'])
  expect([...el.querySelectorAll('p')]).toEqual([before[2], before[1], before[0]])
  expect(input.value).toBe('typed')
  expect(document.activeElement).toBe(input)
})
