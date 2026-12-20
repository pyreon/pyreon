/**
 * An error handler that mounts something (a toast, an error panel) opens and
 * closes a component's cleanup frame. The failing effect must keep the
 * `onCleanup` callbacks it registered before it threw: before, they were lost
 * for good, so its timers and listeners leaked.
 */
import { h } from '@pyreon/core'
import { computed, effect, onCleanup, setErrorHandler, signal } from '@pyreon/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '../index'

const mountToast = () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  mount(
    h(() => h('i', null, 'toast'), null),
    host,
  )
}

afterEach(() => {
  setErrorHandler(() => {})
  document.body.innerHTML = ''
})

describe('an error handler that mounts keeps the failing run its cleanups', () => {
  it('a failing effect', () => {
    const s = signal(0)
    let cleaned = 0
    setErrorHandler(mountToast)
    effect(() => {
      s()
      onCleanup(() => {
        cleaned++
      })
      if (s() === 0) throw new Error('first')
    })
    s.set(1)
    expect(cleaned).toBe(1)
    expect(document.body.querySelectorAll('i').length).toBe(1)
  })

  it('the reader of a failing computed', () => {
    const s = signal(0)
    let cleaned = 0
    setErrorHandler(mountToast)
    const c = computed(() => {
      if (s() === 0) throw new Error('c')

      return 1
    })
    effect(() => {
      s()
      onCleanup(() => {
        cleaned++
      })
      c()
    })
    s.set(1)
    expect(cleaned).toBe(1)
  })
})
