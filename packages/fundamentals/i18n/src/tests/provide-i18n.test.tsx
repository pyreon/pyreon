import { h, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { createI18n, provideI18n, useI18n } from '../index'

test('provideI18n in a component is what <I18nProvider> is around one', () => {
  const i18n = createI18n({ locale: 'en', messages: { en: { hi: 'Hello' }, cs: { hi: 'Ahoj' } } })
  const Greeting = () => {
    const { t } = useI18n()

    return h('b', null, () => t('hi'))
  }
  const Layout = (props: { children?: VNodeChild }) => {
    provideI18n(i18n)

    return h('main', null, props.children)
  }
  const el = document.createElement('div')
  const unmount = mount(h(Layout, null, h(Greeting, null)), el)
  expect(el.querySelector('b')!.textContent).toBe('Hello')
  i18n.locale.set('cs')
  expect(el.querySelector('b')!.textContent).toBe('Ahoj')
  unmount()
})
