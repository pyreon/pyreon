import { effectScope } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UrlStateSignal } from '../types'
import { useUrlState } from '../index'
import { ownScope, tick } from './helpers'

ownScope()

/** Helper: set window.location.search to a given query string. */
function setSearch(search: string) {
  const url = new URL(window.location.href)
  url.search = search
  history.replaceState(null, '', url.toString())
}

describe('coverage gaps', () => {
  beforeEach(() => {
    setSearch('')
  })

  afterEach(() => {
    setSearch('')
  })

  // ── writeUrl repeat default-equality (.every callback — use-url-state L109) ─
  //
  // When a repeat array has the SAME length as the default AND every element
  // matches, the param is removed. The `.every((v, i) => v === defaultArr[i])`
  // callback only runs when the length check already passed AND length > 0.
  describe('repeat default equality element-wise', () => {
    it('removes the param when set equals a non-empty default element-wise', async () => {
      const tags = useUrlState('tags', ['a', 'b'] as string[], { arrayFormat: 'repeat' })
      // First push a different value so the param is present in the URL.
      tags.set(['x', 'y'])
      await tick()
      expect(new URLSearchParams(window.location.search).getAll('tags')).toEqual(['x', 'y'])

      // Now set back to the default — same length (2 === 2) AND every element
      // matches → the `.every` callback runs for each index and returns true.
      tags.set(['a', 'b'])
      await tick()
      expect(new URLSearchParams(window.location.search).has('tags')).toBe(false)
    })

    it('keeps the param when same length but an element differs', async () => {
      const tags = useUrlState('tags', ['a', 'b'] as string[], { arrayFormat: 'repeat' })
      // Same length as default (2) but second element differs → `.every` returns
      // false on the differing index → param is written, not removed.
      tags.set(['a', 'z'])
      await tick()
      expect(new URLSearchParams(window.location.search).getAll('tags')).toEqual(['a', 'z'])
    })
  })

  it('a debounced edit lands even when its cell is gone: the user made it', async () => {
    vi.useFakeTimers()
    const scope = effectScope()
    let page!: UrlStateSignal<number>
    scope.runInScope(() => {
      page = useUrlState('page', 1, { debounceMs: 100 })
    })
    page.set(5)
    scope.dispose()
    vi.advanceTimersByTime(100)
    expect(new URLSearchParams(window.location.search).get('page')).toBe('5')
    vi.useRealTimers()
  })
})
