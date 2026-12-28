import { afterEach, describe, expect, it, vi } from 'vitest'
import { spyOnErrors } from '../reported-errors'

describe('spyOnErrors', () => {
  afterEach(() => void vi.restoreAllMocks())

  it.each([
    ['has a reportError()', vi.fn()],
    ['has none', undefined],
  ])('hears both ways of reporting where the platform %s', (_name, platform) => {
    Object.defineProperty(globalThis, 'reportError', { value: platform, configurable: true, writable: true })
    const errors = spyOnErrors()
    const one = new Error('one')
    globalThis.reportError(one)
    console.error('[Pyreon]', 'two')

    expect(errors.mock.calls).toEqual([[one], ['[Pyreon]', 'two']])
    if (platform) expect(platform).not.toHaveBeenCalled()
  })
})
