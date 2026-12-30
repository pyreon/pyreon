/**
 * A pass of the Vue layer is one batch: what is bound to the page waits for its end. A watcher and the render of a component only
 * ask for a turn (`_asksOnly`), and `_tellAskers()` lets them ask in the middle of it.
 */
import { beforeEach, expect, it, vi } from 'vitest'
import { batch, computed, effect, signal } from '../index'
import { _asksOnly, _tellAskers } from '../internal'

let log: string[]

beforeEach(() => {
  log = []
})

/** An effect that says each value after the first one. */
function follow(name: string, read: () => unknown, asksOnly: boolean): void {
  let isFirst = true
  effect(() => {
    if (asksOnly) _asksOnly()
    const value = read()
    if (!isFirst) log.push(`${name} ${String(value)}`)
    isFirst = false
  })
}

it('tells those who only ask of a write at once, and everybody else at the end of the batch', () => {
  const n = signal(0)
  follow('page', n, false)
  follow('watcher', n, true)
  batch(() => {
    n.set(1)
    expect(log).toEqual([])
    _tellAskers()
    expect(log).toEqual(['watcher 1'])
    _tellAskers()
    expect(log).toEqual(['watcher 1'])
    n.set(2)
    _tellAskers()
    expect(log).toEqual(['watcher 1', 'watcher 2'])
  })
  expect(log).toEqual(['watcher 1', 'watcher 2', 'page 2'])
})

it('tells them of a write since the last call at the end as well', () => {
  const n = signal(0)
  follow('watcher', n, true)
  batch(() => {
    n.set(1)
    _tellAskers()
    n.set(2)
  })
  expect(log).toEqual(['watcher 1', 'watcher 2'])
})

it('asks a computed first, which may have the same value', () => {
  const n = signal(1)
  const isOdd = computed(() => n() % 2 === 1)
  follow('watcher', isOdd, true)
  follow('page', isOdd, false)
  batch(() => {
    n.set(3)
    _tellAskers()
    expect(log).toEqual([])
    n.set(4)
    _tellAskers()
    expect(log).toEqual(['watcher false'])
  })
  expect(log).toEqual(['watcher false', 'page false'])
})

it('goes on after one that throws', () => {
  const n = signal(0)
  effect(() => {
    _asksOnly()
    if (n() === 1) throw new Error('no')
  })
  follow('watcher', n, true)
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    batch(() => {
      n.set(1)
      _tellAskers()
      expect(log).toEqual(['watcher 1'])
    })
  } catch {
    // The error of an effect may come out of the batch.
  }
  errors.mockRestore()
  expect(log).toEqual(['watcher 1'])
})

it('does nothing outside a batch, where everybody has heard already', () => {
  const n = signal(0)
  follow('page', n, false)
  follow('watcher', n, true)
  n.set(1)
  const told = [...log]
  _tellAskers()
  expect(log).toEqual(told)
  expect(told.toSorted()).toEqual(['page 1', 'watcher 1'])
})

it('leaves it to the flush that runs, when an effect in it calls', () => {
  const [n, m] = [signal(0), signal(0)]
  follow('watcher', m, true)
  effect(() => {
    if (!n()) return
    m.set(1)
    _tellAskers()
    log.push('effect ends')
  })
  batch(() => n.set(1))
  expect(log).toEqual(['effect ends', 'watcher 1'])
})
