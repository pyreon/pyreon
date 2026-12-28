/** A load that fails, in a list that really scrolls: the observer has nothing new to say while its element stays in view. */
import { h, registerErrorHandler } from '@pyreon/core'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useInfiniteScroll } from '../useInfiniteScroll'

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))))

let list!: HTMLElement
let stop: () => void
let errors: unknown[]
let unregister: () => void
/** The browser's own report of an error that nobody took would fail the run. */
const taken = (event: ErrorEvent) => event.preventDefault()

beforeEach(() => {
  errors = []
  unregister = registerErrorHandler(({ error }) => void errors.push(error))
  window.addEventListener('error', taken)
})

afterEach(() => {
  stop()
  unregister()
  window.removeEventListener('error', taken)
})

/** A list of 100 px with content of 300 px. */
function show(load: () => void | Promise<void>): void {
  const Page = () => {
    const { ref } = useInfiniteScroll(load, { threshold: 50 })

    return h(
      'div',
      { style: 'height: 100px; overflow-y: auto', ref: (el: HTMLElement | null) => (el && (list = el), ref(el)) },
      h('div', { style: 'height: 300px' }),
    )
  }
  stop = mountInBrowser(h(Page, null)).unmount
}

const scroll = async (to: number) => {
  list.scrollTop = to
  await frame()
}

describe('useInfiniteScroll when a load fails', () => {
  it.each([
    ['a promise that rejects', (error: Error) => Promise.reject(error)],
    [
      'a function that throws',
      (error: Error) => {
        throw error
      },
    ],
  ])('%s: the error is reported once, and the next scroll tries again', async (_, fail) => {
    const offline = new Error('offline')
    let calls = 0
    show(() => (++calls === 1 ? fail(offline) : undefined))
    await scroll(180)
    expect([calls, errors]).toEqual([1, [offline]])
    // Nothing happens by itself.
    await frame()
    expect(calls).toBe(1)
    // The end was in view all the time.
    await scroll(190)
    expect([calls, errors]).toEqual([2, [offline]])
  })

  it('nothing tries again when the list has gone', async () => {
    let calls = 0
    let refuse!: (error: Error) => void
    show(() => {
      calls++

      return new Promise((_, reject) => (refuse = reject))
    })
    await scroll(180)
    stop()
    refuse(new Error('too late'))
    await frame()
    list.dispatchEvent(new Event('scroll'))
    await frame()
    expect([calls, errors.length]).toEqual([1, 1])
  })
})
