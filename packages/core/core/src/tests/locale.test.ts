import { effectScope, setContextOwner, signal } from '@pyreon/reactivity'
import { documentLocale, provideLocaleSource, useLocaleSource } from '../locale'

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
      provideLocaleSource({ locale: lang, switchTo: (tag) => lang.set(tag) })
      const source = useLocaleSource()
      expect(source?.locale?.()).toBe('en')
      void source?.switchTo?.('cs')
      expect(source?.locale?.()).toBe('cs')
    })
  })

  test('a nested time zone keeps every field of the outer source', () => {
    const switchTo = (): void => {}
    const translate = (): string => 'x'
    const outer = within(() => {
      provideLocaleSource({ locale: () => 'ar', dir: () => 'rtl', switchTo, translate })
    })
    within(() => {
      const merged = provideLocaleSource({ timeZone: () => 'Asia/Tokyo' })
      expect(merged.locale?.()).toBe('ar')
      expect(merged.dir?.()).toBe('rtl')
      expect(merged.switchTo).toBe(switchTo)
      expect(merged.translate).toBe(translate)
      expect(merged.timeZone?.()).toBe('Asia/Tokyo')
      expect(useLocaleSource()).toBe(merged)
    }, outer.scope)
  })

  test('a nested locale keeps the outer zone but not the outer direction, switcher or messages', () => {
    const outer = within(() => {
      provideLocaleSource({
        locale: () => 'ar',
        timeZone: () => 'Asia/Dubai',
        dir: () => 'rtl',
        switchTo: () => {},
        translate: () => 'مرحبا',
      })
    })
    within(() => {
      const merged = provideLocaleSource({ locale: () => 'en' })
      expect(merged.locale?.()).toBe('en')
      expect(merged.timeZone?.()).toBe('Asia/Dubai')
      expect(merged.dir, 'the outer rtl direction describes the outer locale').toBeUndefined()
      expect(merged.switchTo).toBeUndefined()
      expect(merged.translate).toBeUndefined()
    }, outer.scope)
  })

  test('documentLocale is undefined without a document (the server)', () => {
    expect(documentLocale()).toBeUndefined()
  })
})
