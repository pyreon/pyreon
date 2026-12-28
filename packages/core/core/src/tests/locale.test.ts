import { effectScope, setContextOwner, signal } from '@pyreon/reactivity'
import { provideLocaleSource, useLocaleSource } from '../locale'

// The shared locale source. Context resolution is driven through
// `setContextOwner` as in the colour-mode spec; the readers (ambient, format,
// i18n, zero) are covered in their own packages and in the pair tests.
function within<T>(fn: () => T, parent?: ReturnType<typeof effectScope>): { result: T; scope: ReturnType<typeof effectScope> } {
  const scope = effectScope()
  if (parent) scope._parent = parent
  const prev = setContextOwner(scope)
  try {
    return { result: fn(), scope }
  } finally {
    setContextOwner(prev)
  }
}

describe('locale source', () => {
  test('with no provider there is no source', () => {
    expect(useLocaleSource()).toBeUndefined()
  })

  test('a provider is visible below it and nowhere else', () => {
    within(() => {
      provideLocaleSource({ locale: () => 'de' })
      expect(useLocaleSource()?.locale?.()).toBe('de')
    })
    expect(useLocaleSource()).toBeUndefined()
  })

  test('accessors are read live: a signal-backed source follows a switch', () => {
    const lang = signal('en')
    within(() => {
      provideLocaleSource({ locale: lang })
      const source = useLocaleSource()
      expect(source?.locale?.()).toBe('en')
      lang.set('cs')
      expect(source?.locale?.()).toBe('cs')
    })
  })

  test('a nested time zone keeps the outer locale', () => {
    const outer = within(() => {
      provideLocaleSource({ locale: () => 'ar' })
    })
    within(() => {
      const merged = provideLocaleSource({ timeZone: () => 'Asia/Tokyo' })
      expect(merged.locale?.()).toBe('ar')
      expect(merged.timeZone?.()).toBe('Asia/Tokyo')
      expect(useLocaleSource()).toBe(merged)
    }, outer.scope)
  })

  test('a nested locale keeps the outer zone', () => {
    const outer = within(() => {
      provideLocaleSource({ locale: () => 'ar', timeZone: () => 'Asia/Dubai' })
    })
    within(() => {
      const merged = provideLocaleSource({ locale: () => 'en' })
      expect(merged.locale?.()).toBe('en')
      expect(merged.timeZone?.()).toBe('Asia/Dubai')
    }, outer.scope)
  })

  describe('a value Intl rejects never reaches a reader', () => {
    let warn: ReturnType<typeof vi.spyOn>
    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    })
    afterEach(() => warn.mockRestore())

    test.each([['e'], [''], ['not a tag'], ['../../etc/passwd'], ['"><script>'], [`en-x-${'a-'.repeat(60)}a`]])('the tag %j reads as en', (tag) => {
      within(() => {
        const source = provideLocaleSource({ locale: () => tag })
        expect(source.locale?.()).toBe('en')
        expect(useLocaleSource()?.locale?.()).toBe('en')
      })
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]?.[0]).toContain('[Pyreon] provideLocaleSource()')
    })

    test.each([['Mars/Phobos'], ['']])('the zone %j reads as UTC', (zone) => {
      within(() => {
        expect(provideLocaleSource({ timeZone: () => zone }).timeZone?.()).toBe('UTC')
      })
      expect(warn.mock.calls[0]?.[0]).toContain('IANA time zone')
    })

    test('an accessor that returns nothing is rejected from the first read on', () => {
      // Types forbid it; a value read from untyped data (`() => user.locale`) does it anyway.
      const nothing = (() => undefined) as unknown as () => string
      within(() => {
        const source = provideLocaleSource({ locale: nothing, timeZone: nothing })
        expect([source.locale?.(), source.locale?.()]).toEqual(['en', 'en'])
        expect(source.timeZone?.()).toBe('UTC')
      })
      expect(warn).toHaveBeenCalledTimes(2)
    })

    test('it is checked on every change, warned once per bad value, and a valid tag is canonical', () => {
      const lang = signal('pt-br')
      within(() => {
        const read = provideLocaleSource({ locale: lang }).locale
        expect(read?.()).toBe('pt-BR')
        lang.set('not a tag')
        expect([read?.(), read?.()]).toEqual(['en', 'en'])
        expect(warn).toHaveBeenCalledTimes(1)
        lang.set('cs')
        expect(read?.()).toBe('cs')
      })
      expect(warn).toHaveBeenCalledTimes(1)
    })

    test('an underscore separator (a message file name) is read as a hyphen, without a warning', () => {
      within(() => {
        expect(provideLocaleSource({ locale: () => 'de_DE' }).locale?.()).toBe('de-DE')
        expect(provideLocaleSource({ locale: () => 'DE-de' }).locale?.()).toBe('de-DE')
        expect(provideLocaleSource({ locale: () => 'zh_Hant_TW' }).locale?.()).toBe('zh-Hant-TW')
      })
      expect(warn).not.toHaveBeenCalled()
    })

    test('the warning does not print a huge value', () => {
      within(() => provideLocaleSource({ locale: () => 'x'.repeat(5000) }).locale?.())
      expect(String(warn.mock.calls[0]?.[0]).length).toBeLessThan(300)
    })
  })
})
