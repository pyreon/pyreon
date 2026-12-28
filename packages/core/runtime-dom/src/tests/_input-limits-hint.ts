import { h } from '@pyreon/core'
import { afterEach, vi } from 'vitest'
import { mount } from '../index'

const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
const container = document.createElement('div')
let stop: (() => void) | undefined

afterEach(() => stop?.())

/** Mounts `h('input', props)`; `after(change)` gives what the field shows after a change, and the hints so far. */
export function hintsOf(props: Record<string, unknown>) {
  stop?.()
  warn.mockClear()
  stop = mount(h('input', props), container)
  const field = container.querySelector('input')!

  return {
    field,
    warn,
    after: async (change?: () => void): Promise<[string, number]> => {
      change?.()
      await Promise.resolve()

      return [field.value, warn.mock.calls.length]
    },
  }
}
