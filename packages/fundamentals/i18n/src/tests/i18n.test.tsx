import { h } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { I18nProvider, useI18n } from '../context'
import { createI18n } from '../create-i18n'
import { interpolate } from '../interpolation'
import { resolvePluralCategory } from '../pluralization'
import { parseRichText, Trans } from '../trans'
import type { TranslationDictionary } from '../types'

// <Trans> returns a reactive ACCESSOR (so it re-renders on locale change); these
// unit tests assert on the RESOLVED output, so invoke it. Reactivity itself is
// covered by the mount + locale.set specs in trans-context.test.tsx.
function resolveTrans(props: Parameters<typeof Trans>[0]): unknown {
  return (Trans(props) as () => unknown)()
}

// ─── interpolate ─────────────────────────────────────────────────────────────

describe('interpolate', () => {
  it('replaces placeholders with values', () => {
    expect(interpolate('Hello {{name}}!', { name: 'Alice' })).toBe('Hello Alice!')
  })

  it('handles multiple placeholders', () => {
    expect(interpolate('{{greeting}}, {{name}}!', { greeting: 'Hi', name: 'Bob' })).toBe('Hi, Bob!')
  })

  it('handles whitespace inside braces', () => {
    expect(interpolate('Hello {{ name }}!', { name: 'Alice' })).toBe('Hello Alice!')
  })

  it('leaves unmatched placeholders as-is', () => {
    expect(interpolate('Hello {{name}}!', {})).toBe('Hello {{name}}!')
  })

  it('returns template unchanged when no values provided', () => {
    expect(interpolate('Hello {{name}}!')).toBe('Hello {{name}}!')
  })

  it('returns template unchanged when no placeholders present', () => {
    expect(interpolate('Hello world!', { name: 'Alice' })).toBe('Hello world!')
  })

  it('handles number values', () => {
    expect(interpolate('Count: {{count}}', { count: 42 })).toBe('Count: 42')
  })
})

// ─── resolvePluralCategory ───────────────────────────────────────────────────

describe('resolvePluralCategory', () => {
  it('returns "one" for count 1 in English', () => {
    expect(resolvePluralCategory('en', 1)).toBe('one')
  })

  it('returns "other" for count 0 in English', () => {
    expect(resolvePluralCategory('en', 0)).toBe('other')
  })

  it('returns "other" for count > 1 in English', () => {
    expect(resolvePluralCategory('en', 5)).toBe('other')
  })

  it('uses custom plural rules when provided', () => {
    const rules = {
      custom: (count: number) => (count === 0 ? 'zero' : count === 1 ? 'one' : 'other'),
    }
    expect(resolvePluralCategory('custom', 0, rules)).toBe('zero')
    expect(resolvePluralCategory('custom', 1, rules)).toBe('one')
    expect(resolvePluralCategory('custom', 5, rules)).toBe('other')
  })
})

// ─── createI18n ──────────────────────────────────────────────────────────────

describe('createI18n', () => {
  const en = {
    greeting: 'Hello {{name}}!',
    farewell: 'Goodbye',
    nested: {
      deep: {
        key: 'Deep value',
      },
    },
  }

  const de = {
    greeting: 'Hallo {{name}}!',
    farewell: 'Auf Wiedersehen',
    nested: {
      deep: {
        key: 'Tiefer Wert',
      },
    },
  }

  it('translates a simple key', () => {
    const i18n = createI18n({ locale: 'en', messages: { en } })
    expect(i18n.t('greeting', { name: 'Alice' })).toBe('Hello Alice!')
  })

  it('translates nested keys with dot notation', () => {
    const i18n = createI18n({ locale: 'en', messages: { en } })
    expect(i18n.t('nested.deep.key')).toBe('Deep value')
  })

  it('returns the key itself when missing', () => {
    const i18n = createI18n({ locale: 'en', messages: { en } })
    expect(i18n.t('nonexistent.key')).toBe('nonexistent.key')
  })

  it('falls back to fallbackLocale when key is missing', () => {
    const i18n = createI18n({
      locale: 'de',
      fallbackLocale: 'en',
      messages: { en: { ...en, onlyEn: 'English only' }, de },
    })
    expect(i18n.t('onlyEn')).toBe('English only')
  })

  it('calls onMissingKey when translation is not found', () => {
    const missing: string[] = []
    const i18n = createI18n({
      locale: 'en',
      messages: { en },
      onMissingKey: (locale, key) => {
        missing.push(`${locale}:${key}`)
        return `[MISSING: ${key}]`
      },
    })

    expect(i18n.t('unknown')).toBe('[MISSING: unknown]')
    expect(missing).toEqual(['en:unknown'])
  })

  it('falls back to key when onMissingKey returns void', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en },
      onMissingKey: () => {
        // intentionally returns undefined
        return undefined
      },
    })

    expect(i18n.t('unknown')).toBe('unknown')
  })

  it('uses fallback locale for plural forms', () => {
    const i18n = createI18n({
      locale: 'de',
      fallbackLocale: 'en',
      messages: {
        en: {
          items_one: '{{count}} item',
          items_other: '{{count}} items',
        },
        de: {},
      },
    })

    // German has no items translation, falls back to English plural forms
    expect(i18n.t('items', { count: 1 })).toBe('1 item')
    expect(i18n.t('items', { count: 5 })).toBe('5 items')
  })

  it('an ACTIVE-locale plural form beats a fallback-only more-specific form', () => {
    // Regression: resolution tried current-then-fallback PER candidate, so a
    // more-specific form present ONLY in the fallback (`items_zero` in en) beat
    // a less-specific form present in the ACTIVE locale (`items_other` in de) —
    // a German user saw the English "No items" at count 0 instead of German
    // "0 Elemente". Active locale must be exhausted before the fallback.
    const i18n = createI18n({
      locale: 'de',
      fallbackLocale: 'en',
      messages: {
        en: { items_zero: 'No items', items_other: '{{count}} items' },
        de: { items_other: '{{count}} Elemente' }, // no items_zero in German
      },
    })
    // count 0: de has no items_zero, but de HAS items_other → German wins.
    expect(i18n.t('items', { count: 0 })).toBe('0 Elemente') // was 'No items'
    // A key entirely missing from de still falls back to en (unchanged).
    const i18n2 = createI18n({
      locale: 'de',
      fallbackLocale: 'en',
      messages: { en: { greeting: 'Hello' }, de: {} },
    })
    expect(i18n2.t('greeting')).toBe('Hello')
  })

  it('reactively updates when locale changes', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en, de },
    })

    const results: string[] = []
    const cleanup = effect(() => {
      results.push(i18n.t('farewell'))
    })

    expect(results).toEqual(['Goodbye'])

    i18n.locale.set('de')
    expect(results).toEqual(['Goodbye', 'Auf Wiedersehen'])

    cleanup.dispose()
  })

  it('reactively updates when messages are added', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en },
    })

    const results: string[] = []
    const cleanup = effect(() => {
      results.push(i18n.t('newKey'))
    })

    expect(results).toEqual(['newKey']) // Missing key returns key itself

    i18n.addMessages('en', { newKey: 'New value!' })
    expect(results).toEqual(['newKey', 'New value!'])

    cleanup.dispose()
  })

  it('reports available locales', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en, de },
    })
    expect(i18n.availableLocales()).toEqual(['en', 'de'])
  })

  it('exists() checks key presence', () => {
    const i18n = createI18n({ locale: 'en', messages: { en } })
    expect(i18n.exists('greeting')).toBe(true)
    expect(i18n.exists('nested.deep.key')).toBe(true)
    expect(i18n.exists('nonexistent')).toBe(false)
  })

  it('exists() checks namespaced keys', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: {} },
    })
    i18n.addMessages('en', { title: 'Admin Panel' }, 'admin')
    expect(i18n.exists('admin:title')).toBe(true)
    expect(i18n.exists('admin:nonexistent')).toBe(false)
  })

  it('exists() checks fallback locale', () => {
    const i18n = createI18n({
      locale: 'de',
      fallbackLocale: 'en',
      messages: { en: { ...en, onlyEn: 'yes' }, de },
    })
    expect(i18n.exists('onlyEn')).toBe(true)
  })
})

// ─── Pluralization ───────────────────────────────────────────────────────────

describe('createI18n pluralization', () => {
  it('selects the correct plural form', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: {
        en: {
          items_one: '{{count}} item',
          items_other: '{{count}} items',
        },
      },
    })

    expect(i18n.t('items', { count: 1 })).toBe('1 item')
    expect(i18n.t('items', { count: 5 })).toBe('5 items')
    expect(i18n.t('items', { count: 0 })).toBe('0 items')
  })

  it('falls back to base key when plural form is missing', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: {
        en: {
          items: 'some items', // No _one or _other suffixes
        },
      },
    })

    expect(i18n.t('items', { count: 1 })).toBe('some items')
  })

  it('falls back to basic rules when Intl.PluralRules fails', () => {
    // Use an invalid locale to trigger the catch branch
    const category1 = resolvePluralCategory('invalid-xxx-yyy', 1)
    const category5 = resolvePluralCategory('invalid-xxx-yyy', 5)
    // Intl.PluralRules may either handle it or throw — either way we get a result
    expect(typeof category1).toBe('string')
    expect(typeof category5).toBe('string')
  })

  it('uses custom plural rules', () => {
    const i18n = createI18n({
      locale: 'ar',
      pluralRules: {
        ar: (count: number) => {
          if (count === 0) return 'zero'
          if (count === 1) return 'one'
          if (count === 2) return 'two'
          if (count >= 3 && count <= 10) return 'few'
          return 'other'
        },
      },
      messages: {
        ar: {
          items_zero: 'لا عناصر',
          items_one: 'عنصر واحد',
          items_two: 'عنصران',
          items_few: '{{count}} عناصر',
          items_other: '{{count}} عنصراً',
        },
      },
    })

    expect(i18n.t('items', { count: 0 })).toBe('لا عناصر')
    expect(i18n.t('items', { count: 1 })).toBe('عنصر واحد')
    expect(i18n.t('items', { count: 2 })).toBe('عنصران')
    expect(i18n.t('items', { count: 5 })).toBe('5 عناصر')
    expect(i18n.t('items', { count: 100 })).toBe('100 عنصراً')
  })
})

// ─── Namespaces ──────────────────────────────────────────────────────────────

describe('createI18n namespaces', () => {
  it('supports namespace:key syntax', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: { greeting: 'Hi' } },
    })
    // "greeting" is in the default "common" namespace
    expect(i18n.t('greeting')).toBe('Hi')
  })

  it('loads namespaces asynchronously', async () => {
    const loaderCalls: string[] = []

    const i18n = createI18n({
      locale: 'en',
      loader: async (locale, namespace) => {
        loaderCalls.push(`${locale}:${namespace}`)
        if (namespace === 'auth') {
          return {
            login: 'Log in',
            errors: {
              invalid: 'Invalid credentials',
            },
          }
        }
        return undefined
      },
    })

    expect(i18n.t('auth:login')).toBe('auth:login') // Not loaded yet

    await i18n.loadNamespace('auth')

    expect(loaderCalls).toEqual(['en:auth'])
    expect(i18n.t('auth:login')).toBe('Log in')
    expect(i18n.t('auth:errors.invalid')).toBe('Invalid credentials')
  })

  it('tracks loading state', async () => {
    let resolveLoader: ((dict: TranslationDictionary) => void) | undefined

    const i18n = createI18n({
      locale: 'en',
      loader: async () => {
        return new Promise<TranslationDictionary>((resolve) => {
          resolveLoader = resolve
        })
      },
    })

    expect(i18n.pending()).toBe(false)

    const loadPromise = i18n.loadNamespace('test')
    expect(i18n.pending()).toBe(true)

    resolveLoader!({ hello: 'world' })
    await loadPromise

    expect(i18n.pending()).toBe(false)
  })

  it('does not re-fetch already loaded namespaces', async () => {
    let callCount = 0

    const i18n = createI18n({
      locale: 'en',
      loader: async () => {
        callCount++
        return { key: 'value' }
      },
    })

    await i18n.loadNamespace('test')
    await i18n.loadNamespace('test')

    expect(callCount).toBe(1)
  })

  it('deduplicates concurrent loads for the same namespace', async () => {
    let callCount = 0

    const i18n = createI18n({
      locale: 'en',
      loader: async () => {
        callCount++
        return { key: 'value' }
      },
    })

    // Fire two loads concurrently — should only call loader once
    await Promise.all([i18n.loadNamespace('test'), i18n.loadNamespace('test')])

    expect(callCount).toBe(1)
  })

  it('loadedNamespaces reflects current locale namespaces', async () => {
    const i18n = createI18n({
      locale: 'en',
      loader: async (_locale, ns) => ({ [`${ns}Key`]: 'value' }),
    })

    expect(i18n.loadedNamespaces().size).toBe(0)

    await i18n.loadNamespace('auth')
    expect(i18n.loadedNamespaces().has('auth')).toBe(true)

    await i18n.loadNamespace('admin')
    expect(i18n.loadedNamespaces().has('auth')).toBe(true)
    expect(i18n.loadedNamespaces().has('admin')).toBe(true)
  })

  it('error() is why the last load failed, until that namespace is loaded again', async () => {
    let fail = true
    const seen: [pending: boolean, failed: boolean][] = []
    const i18n = createI18n({
      locale: 'en',
      loader: async (_locale, namespace) => {
        if (namespace === 'auth' && fail) throw new Error('offline')

        return { title: namespace }
      },
    })
    const stop = effect(() => {
      seen.push([i18n.pending(), i18n.error() !== undefined])
    })
    expect(i18n.error()).toBeUndefined()

    await expect(i18n.loadNamespace('auth')).rejects.toThrow('offline')
    expect(i18n.error()).toEqual(new Error('offline'))
    // The end of the load and its failure arrive together.
    expect(seen).toEqual([[false, false], [true, false], [false, true]])

    await i18n.loadNamespace('admin')
    expect(i18n.error()).toEqual(new Error('offline'))

    fail = false
    await i18n.loadNamespace('auth')
    expect(i18n.error()).toBeUndefined()
    expect(i18n.t('auth:title')).toBe('auth')
    stop.dispose()
  })

  it('error() is about what the current locale shows', async () => {
    const i18n = createI18n({
      locale: 'de',
      fallbackLocale: 'en',
      loader: async (locale, namespace) => {
        throw new Error(`${locale}:${namespace}`)
      },
    })
    const load = (namespace: string, locale: string) => i18n.loadNamespace(namespace, locale).catch(() => {})
    await load('shop', 'de')
    expect(i18n.error()).toEqual(new Error('de:shop'))

    // Another locale has nothing missing; back in this one it is missing still.
    i18n.locale.set('en')
    expect(i18n.error()).toBeUndefined()
    i18n.locale.set('de-AT')
    expect(i18n.error()).toEqual(new Error('de:shop'))

    // A locale that is loaded in advance does not hide the failure on the page, the fallback is part of it.
    await load('shop', 'cs')
    expect(i18n.error()).toEqual(new Error('de:shop'))
    await load('shop', 'en')
    expect(i18n.error()).toEqual(new Error('en:shop'))
  })

  it('messages that arrive through addMessages clear the failure of that namespace, also while it is loading', async () => {
    let reject!: (reason: Error) => void
    const i18n = createI18n({
      locale: 'en',
      loader: () =>
        new Promise((_, r) => {
          reject = r
        }),
    })
    const seen: unknown[] = []
    const stop = effect(() => {
      seen.push(i18n.error())
    })
    const failure = new Error('offline')
    const failing = i18n.loadNamespace('shop')
    reject(failure)
    await expect(failing).rejects.toBe(failure)
    i18n.addMessages('en', { title: 'Nav' }, 'nav')
    expect(i18n.error()).toBe(failure)
    i18n.addMessages('en', { title: 'Shop' }, 'shop')
    expect(i18n.error()).toBeUndefined()

    const late = i18n.loadNamespace('cart')
    i18n.addMessages('en', { title: 'Cart' }, 'cart')
    reject(failure)
    await expect(late).rejects.toBe(failure)
    expect(i18n.error()).toBeUndefined()
    expect(seen).toEqual([undefined, failure, undefined])
    stop.dispose()
  })

  it('a loader that throws at once, or rejects without a reason, is a failed load', async () => {
    const thrown = createI18n({
      locale: 'en',
      loader: () => {
        throw new Error('no such file')
      },
    })
    await expect(thrown.loadNamespace('auth')).rejects.toThrow('no such file')
    expect([thrown.pending(), thrown.error()]).toEqual([false, new Error('no such file')])

    const silent = createI18n({ locale: 'en', loader: () => Promise.reject() })
    await expect(silent.loadNamespace('auth')).rejects.toThrow('[Pyreon]')
    expect(silent.error()).toBeInstanceOf(Error)
  })

  it('loadNamespace is a no-op without a loader', async () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: { key: 'value' } },
    })

    await i18n.loadNamespace('test') // Should not throw
    expect(i18n.pending()).toBe(false)
  })

  it('handles loader returning undefined', async () => {
    const i18n = createI18n({
      locale: 'en',
      loader: async () => undefined,
    })

    await i18n.loadNamespace('missing')
    expect(i18n.loadedNamespaces().has('missing')).toBe(false)
  })

  it('handles loader errors gracefully', async () => {
    const i18n = createI18n({
      locale: 'en',
      loader: async () => {
        throw new Error('Network error')
      },
    })

    await expect(i18n.loadNamespace('test')).rejects.toThrow('Network error')
    expect(i18n.pending()).toBe(false) // Loading state cleaned up
  })

  it('addMessages does not corrupt store when source is mutated', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: {} } })

    const source = { greeting: 'Hello' }
    i18n.addMessages('en', source)

    // Mutating the source should not affect the store
    source.greeting = 'MUTATED'
    expect(i18n.t('greeting')).toBe('Hello')
  })

  it('loads namespace for a specific locale', async () => {
    const loaderCalls: string[] = []

    const i18n = createI18n({
      locale: 'en',
      loader: async (locale, namespace) => {
        loaderCalls.push(`${locale}:${namespace}`)
        return { key: `${locale} value` }
      },
    })

    await i18n.loadNamespace('common', 'de')
    expect(loaderCalls).toEqual(['de:common'])
  })

  it('addMessages merges into existing namespace', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: {
        en: { existing: 'yes' },
      },
    })

    i18n.addMessages('en', { added: 'also yes' })
    expect(i18n.t('existing')).toBe('yes')
    expect(i18n.t('added')).toBe('also yes')
  })

  it('addMessages deep-merges nested dictionaries', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: {
        en: {
          errors: {
            auth: 'Auth error',
          },
        },
      },
    })

    i18n.addMessages('en', {
      errors: {
        network: 'Network error',
      },
    })

    expect(i18n.t('errors.auth')).toBe('Auth error')
    expect(i18n.t('errors.network')).toBe('Network error')
  })

  it('addMessages to a specific namespace', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: {} },
    })

    i18n.addMessages('en', { title: 'Dashboard' }, 'admin')
    expect(i18n.t('admin:title')).toBe('Dashboard')
  })

  it('addMessages creates locale if not exists', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: {} } })

    i18n.addMessages('fr', { greeting: 'Bonjour' })
    i18n.locale.set('fr')
    expect(i18n.t('greeting')).toBe('Bonjour')
    expect(i18n.availableLocales()).toContain('fr')
  })
})

// ─── Locale switching with namespaces ────────────────────────────────────────

describe('createI18n locale switching', () => {
  it('reloads translations when switching locale with loader', async () => {
    const translations: Record<string, Record<string, TranslationDictionary>> = {
      en: { common: { hello: 'Hello' } },
      de: { common: { hello: 'Hallo' } },
    }

    const i18n = createI18n({
      locale: 'en',
      loader: async (locale, ns) => translations[locale]?.[ns],
    })

    await i18n.loadNamespace('common')
    expect(i18n.t('hello')).toBe('Hello')

    i18n.locale.set('de')
    await i18n.loadNamespace('common')
    expect(i18n.t('hello')).toBe('Hallo')
  })

  it('handles mixed static + async messages', async () => {
    const i18n = createI18n({
      locale: 'en',
      messages: {
        en: { staticKey: 'From static' },
      },
      loader: async (_locale, ns) => {
        if (ns === 'dynamic') return { dynamicKey: 'From loader' }
        return undefined
      },
    })

    expect(i18n.t('staticKey')).toBe('From static')
    expect(i18n.t('dynamic:dynamicKey')).toBe('dynamic:dynamicKey')

    await i18n.loadNamespace('dynamic')
    expect(i18n.t('dynamic:dynamicKey')).toBe('From loader')
  })
})

// ─── I18nProvider / useI18n context ──────────────────────────────────────────

describe('I18nProvider / useI18n', () => {
  it('provides i18n instance to child components via useI18n', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: { hello: 'Hello World' } },
    })

    let received: ReturnType<typeof useI18n> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const Child = () => {
      received = useI18n()
      return null
    }
    const unmount = mount(
      <I18nProvider value={i18n}>
        <Child />
      </I18nProvider>,
      el,
    )

    expect(received).toBe(i18n)
    expect(received!.t('hello')).toBe('Hello World')
    unmount()
    el.remove()
  })

  it('renders children passed as a function', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: { key: 'Value' } },
    })

    let received: ReturnType<typeof useI18n> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const Child = () => {
      received = useI18n()
      return null
    }
    const unmount = mount(<I18nProvider value={i18n}>{() => <Child />}</I18nProvider>, el)

    expect(received).toBeDefined()
    expect(received!.t('key')).toBe('Value')
    unmount()
    el.remove()
  })

  it('useI18n throws when called outside I18nProvider', () => {
    let error: Error | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)

    const Child = () => {
      try {
        useI18n()
      } catch (e) {
        error = e as Error
      }
      return null
    }
    const unmount = mount(<Child />, el)

    expect(error).toBeDefined()
    expect(error!.message).toContain('useI18n() must be used within an <I18nProvider>')
    unmount()
    el.remove()
  })

  it('renders direct VNode children (not a function)', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: { test: 'Test value' } },
    })

    let received: ReturnType<typeof useI18n> | undefined
    const el = document.createElement('div')
    document.body.appendChild(el)
    const Child = () => {
      received = useI18n()
      return null
    }
    const unmount = mount(
      <I18nProvider value={i18n}>
        <Child />
      </I18nProvider>,
      el,
    )

    expect(received).toBeDefined()
    expect(received!.t('test')).toBe('Test value')
    unmount()
    el.remove()
  })
})

// ─── Pluralization — Intl.PluralRules unavailable fallback ──────────────────

describe('resolvePluralCategory fallback when Intl is unavailable', () => {
  it('falls back to basic one/other when Intl is undefined', () => {
    const originalIntl = globalThis.Intl
    // @ts-expect-error — temporarily remove Intl
    globalThis.Intl = undefined

    expect(resolvePluralCategory('en', 1)).toBe('one')
    expect(resolvePluralCategory('en', 0)).toBe('other')
    expect(resolvePluralCategory('en', 5)).toBe('other')

    globalThis.Intl = originalIntl
  })
})

// ─── parseRichText ──────────────────────────────────────────────────────────

describe('parseRichText', () => {
  it('returns a single-element array for plain text', () => {
    expect(parseRichText('Hello world')).toEqual(['Hello world'])
  })

  it('returns empty array for empty string', () => {
    expect(parseRichText('')).toEqual([])
  })

  it('parses a single tag', () => {
    expect(parseRichText('Hello <bold>world</bold>!')).toEqual([
      'Hello ',
      { tag: 'bold', children: 'world' },
      '!',
    ])
  })

  it('parses multiple tags', () => {
    expect(parseRichText('Read <terms>terms</terms> and <privacy>policy</privacy>')).toEqual([
      'Read ',
      { tag: 'terms', children: 'terms' },
      ' and ',
      { tag: 'privacy', children: 'policy' },
    ])
  })

  it('handles tags at the start and end', () => {
    expect(parseRichText('<a>start</a> middle <b>end</b>')).toEqual([
      { tag: 'a', children: 'start' },
      ' middle ',
      { tag: 'b', children: 'end' },
    ])
  })

  it('handles adjacent tags with no gap', () => {
    expect(parseRichText('<a>one</a><b>two</b>')).toEqual([
      { tag: 'a', children: 'one' },
      { tag: 'b', children: 'two' },
    ])
  })

  it('leaves unmatched tags as plain text', () => {
    expect(parseRichText('Hello <open>no close')).toEqual(['Hello <open>no close'])
  })
})

// ─── Trans ──────────────────────────────────────────────────────────────────

describe('Trans', () => {
  it('returns plain translated text when no components provided', () => {
    const t = (key: string) => (key === 'hello' ? 'Hello World' : key)
    const result = resolveTrans({ t, i18nKey: 'hello' })
    expect(result).toBe('Hello World')
  })

  it('returns plain translated text with values but no components', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: { greeting: 'Hi {{name}}!' } },
    })
    const result = resolveTrans({
      t: i18n.t,
      i18nKey: 'greeting',
      values: { name: 'Alice' },
    })
    expect(result).toBe('Hi Alice!')
  })

  it('returns plain string when components map is provided but text has no tags', () => {
    const t = () => 'No tags here'
    const result = resolveTrans({
      t,
      i18nKey: 'plain',
      components: { bold: (ch: string) => ({ type: 'strong', children: ch }) },
    })
    expect(result).toBe('No tags here')
  })

  it('invokes component functions for matched tags', () => {
    const t = () => 'Click <link>here</link> please'
    const result = resolveTrans({
      t,
      i18nKey: 'action',
      components: {
        link: (children: string) => ({
          type: 'a',
          props: { href: '/go' },
          children,
        }),
      },
    })

    // Result is a Fragment VNode; check its children
    expect(result).toBeTruthy()
    expect(typeof result).toBe('object')
    // The Fragment wraps: ["Click ", { type: 'a', ... }, " please"]
    const vnode = result as any
    expect(vnode.children.length).toBe(3)
    expect(vnode.children[0]).toBe('Click ')
    expect(vnode.children[1]).toEqual({
      type: 'a',
      props: { href: '/go' },
      children: 'here',
    })
    expect(vnode.children[2]).toBe(' please')
  })

  it('renders unmatched tags as plain text children (no raw HTML)', () => {
    const t = () => 'Hello <unknown>world</unknown>'
    const result = resolveTrans({
      t,
      i18nKey: 'test',
      components: {}, // No matching component
    })

    const vnode = result as any
    expect(vnode.children.length).toBe(2)
    expect(vnode.children[0]).toBe('Hello ')
    // Unmatched tags render children as plain text, stripping markup for safety
    expect(vnode.children[1]).toBe('world')
  })

  it('works with values and components together', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: {
        en: { items: 'You have <bold>{{count}}</bold> items' },
      },
    })

    const result = resolveTrans({
      t: i18n.t,
      i18nKey: 'items',
      values: { count: 42 },
      components: {
        bold: (children: string) => ({ type: 'strong', children }),
      },
    })

    const vnode = result as any
    expect(vnode.children.length).toBe(3)
    expect(vnode.children[0]).toBe('You have ')
    expect(vnode.children[1]).toEqual({ type: 'strong', children: '42' })
    expect(vnode.children[2]).toBe(' items')
  })
})

// ─── addMessages flat keys ──────────────────────────────────────────────────

describe('addMessages flat dot-notation keys', () => {
  it('flat key makes t() resolve via dot notation', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: {} } })
    i18n.addMessages('en', { 'section.title': 'Report' })
    expect(i18n.t('section.title')).toBe('Report')
  })

  it('nested keys still work', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: {} } })
    i18n.addMessages('en', { section: { title: 'Report' } })
    expect(i18n.t('section.title')).toBe('Report')
  })

  it('mixed flat and nested keys', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: {} } })
    i18n.addMessages('en', { 'a.b': 'flat', c: { d: 'nested' } })
    expect(i18n.t('a.b')).toBe('flat')
    expect(i18n.t('c.d')).toBe('nested')
  })
})

// ─── core subpath ───────────────────────────────────────────────────────────

describe('i18n core subpath', () => {
  it('exports createI18n and interpolate without @pyreon/core dependency', async () => {
    const mod = await import('../core')
    expect(mod.createI18n).toBeDefined()
    expect(mod.interpolate).toBeDefined()
  })
})

// ─── Trans: real h() round-trip (parallel coverage for the mock-vnode tests above) ──
//
// The mock-vnode tests above use `{ type, props, children }` literals as
// the components-map return values and assert against the resulting
// Fragment shape. That's the contract at the type level, but it skips
// the path a real consumer actually hits: `h('strong', null, child)` →
// Fragment → `mount` → DOM. PR #197's silent metadata drop was caused
// by exactly this gap (mock literals didn't exercise the real
// rocketstyle/attrs pipeline). This block adds the real-h() parallel:
// the components map returns real VNodes, the Trans output is mounted
// via @pyreon/runtime-dom, and the assertions are on rendered HTML
// (what users see) rather than VNode shape (what tests can lie about).

describe('Trans — real h() + mount round-trip', () => {
  function newContainer(): HTMLElement {
    const el = document.createElement('div')
    document.body.appendChild(el)
    return el
  }

  it('renders a single component-tag through h() into the right DOM', () => {
    const t = () => 'Click <link>here</link> please'
    const result = resolveTrans({
      t,
      i18nKey: 'action',
      components: {
        link: (children: string) => h('a', { href: '/go' }, children),
      },
    })
    const container = newContainer()
    mount(result as never, container)
    // Real h() output rendered as actual <a> with the href attribute set.
    expect(container.innerHTML).toContain('<a href="/go">here</a>')
    expect(container.textContent).toBe('Click here please')
    container.remove()
  })

  it('renders multiple component tags interleaved with plain text', () => {
    const t = () => 'Hi <bold>Alice</bold>, click <link>here</link>'
    const result = resolveTrans({
      t,
      i18nKey: 'mixed',
      components: {
        bold: (children: string) => h('strong', null, children),
        link: (children: string) => h('a', { href: '/go' }, children),
      },
    })
    const container = newContainer()
    mount(result as never, container)
    expect(container.innerHTML).toContain('<strong>Alice</strong>')
    expect(container.innerHTML).toContain('<a href="/go">here</a>')
    expect(container.textContent).toBe('Hi Alice, click here')
    container.remove()
  })

  it('combines values + components and renders the interpolated DOM', () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: { items: 'You have <bold>{{count}}</bold> items' } },
    })
    const result = resolveTrans({
      t: i18n.t,
      i18nKey: 'items',
      values: { count: 42 },
      components: { bold: (children: string) => h('strong', null, children) },
    })
    const container = newContainer()
    mount(result as never, container)
    expect(container.innerHTML).toContain('<strong>42</strong>')
    expect(container.textContent).toBe('You have 42 items')
    container.remove()
  })

  it('renders unmatched tags as plain text (no raw HTML injection)', () => {
    const t = () => 'Hello <unknown>world</unknown>'
    const result = resolveTrans({
      t,
      i18nKey: 'safety',
      components: { bold: (children: string) => h('strong', null, children) },
    })
    const container = newContainer()
    mount(result as never, container)
    // The unknown tag must NOT appear in the rendered DOM. It falls
    // back to plain text, which is the XSS-safety contract.
    expect(container.innerHTML).not.toContain('<unknown>')
    expect(container.textContent).toBe('Hello world')
    container.remove()
  })

  it('plain string (no tags) — Trans returns the string and DOM is text-only', () => {
    const t = () => 'No tags here'
    const result = resolveTrans({
      t,
      i18nKey: 'plain',
      components: { bold: (children: string) => h('strong', null, children) },
    })
    expect(result).toBe('No tags here')
    const container = newContainer()
    mount(result as never, container)
    expect(container.innerHTML).toBe('No tags here')
    container.remove()
  })
})
