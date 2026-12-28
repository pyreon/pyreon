import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localeCases, page } from './useTimeAgo-locale.cases'

describe('useTimeAgo and the locale source, in the browser', () => {
  afterEach(() => vi.useRealTimers())

  localeCases(async (Page) => {
    const el = document.createElement('div')
    const end = mount(h(Page, null), el)
    const text = el.textContent
    end()

    return text
  })

  it('follows a switch at once, and its timer keeps the new language', () => {
    vi.useFakeTimers()
    const locale = signal('de')
    const el = document.createElement('div')
    const end = mount(h(page([10_000], locale), null), el)
    expect(el.textContent).toBe('vor 10 Sekunden|')
    locale.set('en')
    expect(el.textContent).toBe('10 seconds ago|')
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(1000)
    expect(el.textContent).toBe('11 seconds ago|')
    end()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('two languages on one page keep their own', () => {
    const el = document.createElement('div')
    const end = mount(h('div', null, h(page([10_000], () => 'de'), null), h(page([10_000]), null), h(page([10_000], () => 'fr'), null)), el)
    expect(el.textContent).toBe('vor 10 Sekunden|10 seconds ago|il y a 10 secondes|')
    end()
  })
})
