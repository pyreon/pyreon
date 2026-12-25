/**
 * i18n and the one locale source (`@pyreon/core`): an instance follows a signal it is bound to (`locale: signal`),
 * and `<I18nProvider>` provides the source, so every reader below follows `i18n.locale`.
 *
 * ALONE: this suite installs only i18n, core, reactivity and runtime-dom. Readers of the source are core's own
 * `useLocaleSource`, exactly what format, time and calendar read through `@pyreon/ambient`.
 */
import type { LocaleSource, VNodeChild } from '@pyreon/core'
import { h, provideLocaleSource, useLocaleSource } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { createI18n, I18nProvider } from '../index'

const messages = { en: { hello: 'Hello' }, de: { hello: 'Hallo' }, ar: { hello: 'مرحبا' } }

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
  it('readers below see the locale and follow i18n.locale', () => {
    const i18n = createI18n({ locale: 'en', messages })
    let source: LocaleSource | undefined
    const Probe = () => {
      source = useLocaleSource()
      return h('p', null, () => `${source?.locale?.()}|${i18n.dir()}|${i18n.t('hello')}`)
    }
    const { root, done } = render(h(I18nProvider, { value: i18n }, h(Probe, null)))

    expect(root.textContent).toBe('en|ltr|Hello')
    i18n.locale.set('ar')
    expect(root.textContent).toBe('ar|rtl|مرحبا')
    i18n.locale.set('de')
    expect(root.textContent).toBe('de|ltr|Hallo')
    expect(source?.timeZone, 'an instance created with a tag has no zone of its own').toBeUndefined()
    done()
  })
})

describe('createI18n({ locale: signal }) follows the signal', () => {
  it('i18n.locale IS the signal: reads follow it, and a write switches its owner', () => {
    const lang = signal('en')
    const i18n = createI18n({ locale: lang, messages })
    expect(i18n.locale).toBe(lang)
    expect(i18n.t('hello')).toBe('Hello')
    lang.set('de')
    expect(i18n.t('hello')).toBe('Hallo')
    i18n.locale.set('ar')
    expect(lang()).toBe('ar')
    expect(i18n.dir()).toBe('rtl')
  })

  it('I18nProvider keeps the outer source\'s time zone', () => {
    const i18n = createI18n({ locale: 'de', messages })
    let zone: string | undefined
    const Probe = () => {
      zone = useLocaleSource()?.timeZone?.()
      return null
    }
    const Outer = (props: { children?: VNodeChild }) => {
      provideLocaleSource({ timeZone: () => 'Asia/Tokyo' })
      return props.children
    }
    const { done } = render(h(Outer, null, h(I18nProvider, { value: i18n }, h(Probe, null))))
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
