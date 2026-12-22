/**
 * i18n and the one locale source (`@pyreon/core`): an instance follows a source it is bound to (`locale: source`),
 * and `<I18nProvider>` provides the source, so every reader below follows `i18n.locale`.
 *
 * ALONE: this suite installs only i18n, core, reactivity and runtime-dom. Readers of the source are core's own
 * `useLocaleSource`, exactly what format, time and calendar read through `@pyreon/ambient`.
 */
import type { LocaleSource, VNodeChild } from '@pyreon/core'
import { h, useLocaleSource } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { createI18n, I18nProvider } from '../index'
import type { I18nLocaleSource } from '../index'

const messages = { en: { hello: 'Hello', greet: 'Hi {{name}}' }, de: { hello: 'Hallo', greet: 'Servus {{name}}' }, ar: { hello: 'مرحبا' } }

function render(vnode: VNodeChild) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const unmount = mount(vnode as never, root)

  return {
    root,
    done() {
      unmount()
      root.remove()
    },
  }
}

describe('I18nProvider provides the locale source', () => {
  it('readers below see the locale, direction, switcher and translate, and follow i18n.locale', () => {
    const i18n = createI18n({ locale: 'en', messages })
    let source: LocaleSource | undefined
    const Probe = () => {
      source = useLocaleSource()
      return h('p', null, () => `${source?.locale?.()}|${source?.dir?.()}|${source?.translate?.('hello')}`)
    }
    const { root, done } = render(h(I18nProvider, { value: i18n }, h(Probe, null)))

    expect(root.textContent).toBe('en|ltr|Hello')
    i18n.locale.set('ar')
    expect(root.textContent).toBe('ar|rtl|مرحبا')
    void source?.switchTo?.('de')
    expect(i18n.locale()).toBe('de')
    expect(root.textContent).toBe('de|ltr|Hallo')
    expect(source?.translate?.('greet', { name: 'Ana' })).toBe('Servus Ana')
    expect(source?.timeZone, 'an instance created with a tag has no zone of its own').toBeUndefined()
    done()
  })
})

describe('translate: t() without a fallback', () => {
  it('a missing key is undefined, with no warning and no onMissingKey call', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const onMissingKey = vi.fn(() => 'custom')
    const i18n = createI18n({ locale: 'en', messages, onMissingKey })
    expect(i18n.translate('nope')).toBeUndefined()
    expect(i18n.translate('nope', { defaultValue: 'x' })).toBeUndefined()
    expect(i18n.t('nope')).toBe('custom')
    expect(onMissingKey).toHaveBeenCalledTimes(1)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('is reactive: a later addMessages and a switch re-run the reader', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: {} } })
    const seen: Array<string | undefined> = []
    const e = effect(() => {
      seen.push(i18n.translate('late'))
    })
    i18n.addMessages('en', { late: 'arrived' })
    i18n.addMessages('de', { late: 'da' })
    i18n.locale.set('de')
    // Adding messages for another locale may re-run it too (one messages version); what it SAW changes in this order.
    expect(seen.filter((v, i) => i === 0 || v !== seen[i - 1])).toEqual([undefined, 'arrived', 'da'])
    e.dispose()
  })
})

describe('createI18n({ locale: source }) follows the source', () => {
  function makeSource(initial = 'en') {
    const lang = signal(initial)
    const switchTo = vi.fn((tag: string) => lang.set(tag))
    const source: I18nLocaleSource = { locale: lang, switchTo, timeZone: () => 'Asia/Tokyo' }

    return { lang, switchTo, source }
  }

  it('reads the source on every access and writes through switchTo', () => {
    const { lang, switchTo, source } = makeSource()
    const i18n = createI18n({ locale: source, messages })
    expect(i18n.t('hello')).toBe('Hello')
    lang.set('de')
    expect(i18n.locale()).toBe('de')
    expect(i18n.locale.peek()).toBe('de')
    expect(i18n.t('hello')).toBe('Hallo')
    i18n.locale.set('ar')
    expect(switchTo).toHaveBeenLastCalledWith('ar')
    expect(i18n.dir()).toBe('rtl')
    i18n.locale.update((l) => (l === 'ar' ? 'en' : 'ar'))
    expect(switchTo).toHaveBeenLastCalledWith('en')
    expect((i18n.locale as unknown as { _v: string })._v).toBe('en')
    expect(i18n.locale.debug().value).toBe('en')
  })

  it('subscribe and direct fire on each later change only, and stop when disposed', () => {
    const { lang, source } = makeSource()
    const i18n = createI18n({ locale: source, messages })
    const calls: string[] = []
    const off = i18n.locale.subscribe(() => calls.push(`s:${i18n.locale.peek()}`))
    const offDirect = i18n.locale.direct(() => calls.push(`d:${i18n.locale.peek()}`))
    i18n.locale.trigger() // the source owns the value: nothing to force
    lang.set('de')
    off()
    offDirect()
    lang.set('ar')
    expect(calls).toEqual(['s:de', 'd:de'])
  })

  it('a read-only source refuses set with a [Pyreon] error that says what to do', () => {
    const i18n = createI18n({ locale: { locale: () => 'en' }, messages })
    expect(() => i18n.locale.set('de')).toThrow(/^\[Pyreon\] i18n.locale.set\("de"\): the locale source is read-only/)
  })

  it("d() formats in the source's zone; an explicit timeZone wins; the instance exposes the zone", () => {
    const { source } = makeSource()
    const i18n = createI18n({ locale: source, messages })
    const at = Date.UTC(2026, 11, 24, 23, 30)
    expect(i18n.timeZone?.()).toBe('Asia/Tokyo')
    expect(i18n.d(at, { dateStyle: 'short' })).toBe(new Intl.DateTimeFormat('en', { dateStyle: 'short', timeZone: 'Asia/Tokyo' }).format(at))
    expect(i18n.d(at, { dateStyle: 'short', timeZone: 'UTC' })).toBe(new Intl.DateTimeFormat('en', { dateStyle: 'short', timeZone: 'UTC' }).format(at))
    const tagged = createI18n({ locale: 'en', messages })
    expect(tagged.timeZone).toBeUndefined()
  })

  it('I18nProvider passes the bound zone on to readers', () => {
    const { source } = makeSource('de')
    const i18n = createI18n({ locale: source, messages })
    let zone: string | undefined
    const Probe = () => {
      zone = useLocaleSource()?.timeZone?.()
      return null
    }
    const { done } = render(h(I18nProvider, { value: i18n }, h(Probe, null)))
    expect(zone).toBe('Asia/Tokyo')
    done()
  })
})

describe('a locale reaching the loader is path-safe', () => {
  it('refuses a locale with path or URL syntax before calling the loader', async () => {
    const loader = vi.fn(async (_locale: string, _namespace: string) => ({ hello: 'x' }))
    const i18n = createI18n({ locale: 'en', loader })
    for (const bad of ['../../etc/passwd', 'en/../de', 'en%2F..', 'de\\x', '', '.hidden', 'en\u0000']) {
      await expect(i18n.loadNamespace('common', bad)).rejects.toThrow(/\[Pyreon\] i18n: refusing to load namespace "common"/)
    }
    i18n.locale.set('../secrets')
    await expect(i18n.loadNamespace('common')).rejects.toThrow(/matchLocale/)
    expect(loader).not.toHaveBeenCalled()
    await i18n.loadNamespace('common', 'en_US')
    await i18n.loadNamespace('common', 'zh-Hant-TW')
    expect(loader.mock.calls.map((c) => c[0])).toEqual(['en_US', 'zh-Hant-TW'])
  })
})

describe('loadedNamespaces is an accessor of the active locale', () => {
  it('follows the locale and loads', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: { a: 'a' } } })
    expect([...i18n.loadedNamespaces()]).toEqual(['common'])
    i18n.locale.set('de')
    expect([...i18n.loadedNamespaces()]).toEqual([])
  })
})
