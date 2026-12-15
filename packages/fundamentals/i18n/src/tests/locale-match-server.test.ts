// @vitest-environment node
/**
 * On the server there is no device: `preferredLocales()` returns [] and warns
 * once in development, so a server render seeded from it renders the default
 * locale deterministically (two requests never see each other's anything —
 * there is no state to see). NODE environment deliberately: under happy-dom
 * `isServer` is false.
 */
import { isServer } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { _resetPreferredLocalesWarning } from '../internal'
import { matchLocale, preferredLocales } from '../locale-match'

afterEach(() => {
  vi.restoreAllMocks()
  _resetPreferredLocalesWarning()
})

describe('preferredLocales — server', () => {
  it('runs as the server here', () => {
    expect(isServer).toBe(true)
  })

  it('returns [] even when the runtime has a navigator (Node 21+, Bun)', () => {
    vi.stubGlobal('navigator', { language: 'cs-CZ', languages: ['cs-CZ'] })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(preferredLocales()).toEqual([])
      expect(matchLocale(preferredLocales(), ['en', 'cs'], 'en')).toBe('en')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]![0])).toContain('[Pyreon] preferredLocales() has no user preference on the server')
      expect(String(warn.mock.calls[0]![0])).toContain('zero({ i18n })')
      // It says what goes wrong and what the client must start from.
      expect(String(warn.mock.calls[0]![0])).toContain('hydration mismatch')
      expect(String(warn.mock.calls[0]![0])).toContain("start the client from the server's choice (useLocale()), not from preferredLocales()")
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a browser Web Worker (no document, but importScripts and the user navigator) reads navigator.languages', () => {
    // What a dedicated/shared/service worker global looks like to this module: `document` is absent (so isServer is
    // true), `importScripts` is a function on every WorkerGlobalScope, and `navigator` is a WorkerNavigator.
    vi.stubGlobal('navigator', { language: 'cs-CZ', languages: ['cs-CZ', 'zh-hant-tw'] })
    vi.stubGlobal('importScripts', () => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(preferredLocales()).toEqual(['cs-CZ', 'zh-Hant-TW'])
      expect(matchLocale(preferredLocales(), ['en', 'cs'], 'en')).toBe('cs')
      expect(warn).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('warns again only after the reset hook', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    preferredLocales()
    preferredLocales()
    expect(warn).toHaveBeenCalledTimes(1)
    _resetPreferredLocalesWarning()
    preferredLocales()
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('stays silent in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(preferredLocales()).toEqual([])
      expect(warn).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
