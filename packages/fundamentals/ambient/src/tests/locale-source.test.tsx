/**
 * The one locale source (`provideLocaleSource` in `@pyreon/core`). ambient reads it first and writes it through
 * `provideLocale` / `provideTimeZone`, so a package that owns the locale (i18n, zero's routing) provides the source and
 * every formatter follows it, with no dependency between those packages and no bridge code in the app.
 *
 * ALONE: nothing here imports a sibling fundamentals package; the "another package" provider below is core's own
 * `provideLocaleSource`, exactly what that package calls.
 */
import type { VNodeChild } from '@pyreon/core'
import { h, provideLocaleSource, useLocaleSource } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { resetLocaleState } from '../locale'
import { locale, provideLocale, provideTimeZone, setLocale, timeZone } from '../index'

const html = document.documentElement

afterEach(() => {
  resetLocaleState()
  html.removeAttribute('lang')
})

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

describe('ambient alone: the page <html lang> is the default before navigator.language', () => {
  it('no provider, no setLocale: locale() is the canonical <html lang>', () => {
    html.setAttribute('lang', 'de-at')
    expect(locale()).toBe('de-AT')
  })

  it('no <html lang>: the runtime default, as before', () => {
    expect(locale()).toBe(navigator.language)
  })

  it('a malformed <html lang> is ignored, never thrown', () => {
    html.setAttribute('lang', 'en_US')
    expect(locale()).toBe(navigator.language)
  })

  it('setLocale beats <html lang>; a provider beats both', () => {
    html.setAttribute('lang', 'de')
    setLocale('cs')
    expect(locale()).toBe('cs')
    const Scoped = () => {
      provideLocale('fr')
      return h('span', null, () => locale())
    }
    const { root, done } = render(h(Scoped, null))
    expect(root.textContent).toBe('fr')
    done()
  })
})

describe('ambient follows a locale source another package provides', () => {
  it('locale() and timeZone() read the source, reactively', () => {
    const lang = signal('de')
    const zone = signal('Europe/Berlin')
    const Owner = (props: { children?: VNodeChild }) => {
      provideLocaleSource({ locale: lang, timeZone: zone, switchTo: (tag) => lang.set(tag) })
      return props.children as VNodeChild
    }
    const Probe = () => h('span', null, () => `${locale()}|${timeZone()}`)
    const { root, done } = render(h(Owner, null, h(Probe, null)))

    expect(root.textContent).toBe('de|Europe/Berlin')
    lang.set('ar')
    zone.set('Asia/Dubai')
    expect(root.textContent).toBe('ar|Asia/Dubai')
    done()
  })

  it('a source wins over setLocale, so the app has one locale, not two', () => {
    setLocale('cs')
    const Owner = (props: { children?: VNodeChild }) => {
      provideLocaleSource({ locale: () => 'de' })
      return props.children as VNodeChild
    }
    const { root, done } = render(h(Owner, null, h(() => h('span', null, () => locale()), null)))
    expect(root.textContent).toBe('de')
    done()
  })

  it('provideTimeZone under a source keeps its locale and switcher; provideLocale under it drops the switcher', () => {
    const lang = signal('de')
    const switchTo = (tag: string): void => lang.set(tag)
    let zoneScoped: ReturnType<typeof useLocaleSource>
    let localeScoped: ReturnType<typeof useLocaleSource>
    const ZoneChild = () => {
      provideTimeZone('UTC')
      zoneScoped = useLocaleSource()
      return h('b', null, () => `${locale()}|${timeZone()}`)
    }
    const LocaleChild = () => {
      provideLocale('fr')
      localeScoped = useLocaleSource()
      return h('i', null, () => `${locale()}|${timeZone()}`)
    }
    const Owner = () => {
      provideLocaleSource({ locale: lang, timeZone: () => 'Asia/Tokyo', switchTo })
      return h('div', null, h(ZoneChild, null), h(LocaleChild, null))
    }
    const { root, done } = render(h(Owner, null))

    expect(root.querySelector('b')?.textContent).toBe('de|UTC')
    expect(zoneScoped?.switchTo).toBe(switchTo)
    expect(root.querySelector('i')?.textContent).toBe('fr|Asia/Tokyo')
    expect(localeScoped?.switchTo, 'switching from a fixed fr subtree would switch the outer locale').toBeUndefined()
    zoneScoped?.switchTo?.('cs')
    expect(root.querySelector('b')?.textContent).toBe('cs|UTC')
    done()
  })
})
