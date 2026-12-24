import { ErrorBoundary, h } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { _markFlowControl } from '@pyreon/reactivity/internal'
import { _tpl, hydrateRoot } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, beforeEach, expect, it } from 'vitest'

// The browser's own `reportError`. While a test listens to `error` itself, Vitest does
// not count the event.
const seen: unknown[] = []

const listen = (event: ErrorEvent): void => {
  seen.push(event.error)
  event.preventDefault()
}

beforeEach(() => {
  seen.length = 0
  window.addEventListener('error', listen)
})

afterEach(() => window.removeEventListener('error', listen))

it('an error of a text after a click: the window hears it once, and the click handler goes on', () => {
  const count = signal(0)
  const error = new Error('text')
  const text = (): string => {
    if (count() === 1) throw error

    return `n${count()}`
  }
  const saved: number[] = []
  const add = (): void => {
    count.update((n) => n + 1)
    saved.push(count.peek())
  }
  const { container, unmount } = mountInBrowser(h('div', null, h('p', null, text), h('button', { onClick: add }, 'add')))
  const button = query(container, 'button')
  button.click()
  expect(saved).toEqual([1])
  expect(seen).toEqual([error])
  button.click()
  expect(saved).toEqual([1, 2])
  expect(seen).toEqual([error])
  expect(query(container, 'p').textContent).toBe('n2')
  unmount()
})

it('an error of an effect reaches the window too', () => {
  const s = signal(0)
  const error = new Error('effect')
  const e = effect(() => {
    if (s() === 1) throw error
  })
  s.set(1)
  expect(seen).toEqual([error])
  e.dispose()
})

it('a compiled text that throws while the page hydrates: the fallback, and the window hears nothing', () => {
  const host = document.createElement('div')
  host.innerHTML = '<main><!--$--><p>fine</p><!--/$--></main>'
  document.body.append(host)
  const fail = (): null => {
    throw new Error('browser only')
  }
  const page = (): unknown => h('main', null, h(ErrorBoundary, { fallback: () => h('i', null, 'sorry') }, _tpl('<p> </p>', fail) as never))
  const dispose = hydrateRoot(host, h(page as never, null))
  expect(query(host, 'main').textContent).toBe('sorry')
  expect(seen).toEqual([])
  dispose()
  host.remove()
})

it('a notFound() or redirect() that nothing takes does not reach the window', () => {
  const s = signal(0)
  const flow = new Error('Not Found')
  _markFlowControl(flow)
  const e = effect(() => {
    if (s() === 1) throw flow
  })
  s.set(1)
  expect(seen).toEqual([])
  e.dispose()
})
