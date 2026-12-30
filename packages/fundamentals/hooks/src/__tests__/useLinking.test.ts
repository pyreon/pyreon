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

  // "url|the schemes the call names|what happens". The same rows as PyreonLinkingTest.kt and PyreonLinkingTests.swift
  // (`linking-schemes-parity.test.ts` compares them).
  const schemeRows = [
    'myapp://orders/42|myapp|opened',
    'MyApp://orders/42|myapp|opened',
    'myapp://orders/42|MYAPP|opened',
    'myapp://orders/42|other,myapp|opened',
    'https://pyreon.dev|myapp|opened',
    'myapp://orders/42||refused',
    'myapp://orders/42|other|refused',
    'myapp://orders/42|myapp:|refused',
    'javascript:void(0)|javascript|refused',
    ' JavaScript:void(0)|JavaScript|refused',
    'data:text/html,x|data|refused',
    'file:///x|file|refused',
    'content://x/y|content|refused',
    'intent:#Intent;end|intent|refused',
  ]

  it.each(schemeRows)('the schemes option: %s', (row) => {
    const open = vi.fn()
    Object.defineProperty(window, 'open', { value: open, writable: true, configurable: true })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const [url, names, result] = row.split('|') as [string, string, string]
    useLinking().openUrl(url, { schemes: names === '' ? [] : names.split(',') })
    expect(open.mock.calls).toEqual(result === 'opened' ? [[url, '_blank', 'noopener,noreferrer']] : [])
    expect(warn).toHaveBeenCalledTimes(result === 'opened' ? 0 : 1)
    warn.mockRestore()
  })

  it('the schemes of one call do not count for the next one', () => {
    const open = vi.fn()
    Object.defineProperty(window, 'open', { value: open, writable: true, configurable: true })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { openUrl } = useLinking()
    openUrl('myapp://orders/42', { schemes: ['myapp'] })
    openUrl('myapp://orders/42')
    openUrl('myapp://orders/42', {})
    openUrl('myapp://orders/42', { schemes: undefined })
    expect(open).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain("openUrl(url, { schemes: ['myapp'] })")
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
