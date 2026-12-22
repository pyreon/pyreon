import { afterEach, describe, expect, it, vi } from 'vitest'
import { useLinking } from '../useLinking'

const originalOpen = window.open

afterEach(() => {
  Object.defineProperty(window, 'open', {
    value: originalOpen,
    writable: true,
    configurable: true,
  })
})

describe('useLinking', () => {
  // The same table as PyreonLinkingTest.kt and PyreonLinkingTests.swift. `/docs` is the one difference: the web has a
  // page to resolve it against.
  it('opens http, https, mailto, tel and sms URLs, and no other scheme', () => {
    const open = vi.fn()
    Object.defineProperty(window, 'open', { value: open, writable: true, configurable: true })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { openUrl } = useLinking()
    const opened = [
      'https://pyreon.dev', 'http://pyreon.dev/a?b=c#d', 'mailto:hi@pyreon.dev', 'tel:+420123456789', 'sms:+420123456789',
      'HTTPS://pyreon.dev/Path', '  https://pyreon.dev\n', 'ht\ntps://pyreon.dev', '/docs',
    ]
    for (const url of opened) openUrl(url)
    expect(open.mock.calls.map(([url]) => url)).toEqual(opened)
    expect(warn).not.toHaveBeenCalled()

    const refused = [
      'javascript:void(0)', ' JavaScript:void(0)', 'data:text/html,x', 'file:///x', 'intent:#Intent;end', 'content://x/y', 'myapp://home',
    ]
    for (const url of refused) openUrl(url)
    expect(open).toHaveBeenCalledTimes(opened.length)
    expect(warn).toHaveBeenCalledTimes(refused.length)
    warn.mockRestore()
  })

  it('openUrl() hands the URL to window.open with the noopener security posture', () => {
    const open = vi.fn()
    Object.defineProperty(window, 'open', {
      value: open,
      writable: true,
      configurable: true,
    })
    useLinking().openUrl('https://pyreon.dev')
    expect(open).toHaveBeenCalledWith('https://pyreon.dev', '_blank', 'noopener,noreferrer')
  })

  it('is a silent no-op when window.open is unavailable', () => {
    Object.defineProperty(window, 'open', {
      value: undefined,
      writable: true,
      configurable: true,
    })
    expect(() => useLinking().openUrl('https://pyreon.dev')).not.toThrow()
  })
})
