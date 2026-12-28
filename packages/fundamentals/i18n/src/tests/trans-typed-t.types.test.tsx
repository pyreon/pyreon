/**
 * Compile-time tests: `<Trans>` with the `t` of a typed instance (`createI18n<typeof en>()`), written as JSX. `tsc` is
 * what fails here; the assertions at run time only prove that the same lines render.
 */

import type { ExtractProps, VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { createI18n, I18nProvider, Trans, type TransProps, useI18n } from '../index'

const en = {
  terms: 'Read the <a>terms</a>, {{name}}',
  items_one: '<b>{{count}}</b> item',
  items_other: '<b>{{count}}</b> items',
  nav: { home: 'Home', about: 'About' },
} as const

const typed = createI18n<typeof en>({ locale: 'en', messages: { en } })
const plain = createI18n({ locale: 'en', messages: { en } })

function textOf(node: VNodeChild): string {
  const container = document.createElement('div')
  mount(node, container)
  return container.textContent ?? ''
}

describe('<Trans> with a typed t', () => {
  it('takes it, with every form of key that t itself takes', () => {
    const { t } = typed
    const link = <Trans t={t} i18nKey="terms" values={{ name: 'Ada' }} components={{ a: (children) => <a href="/terms">{children}</a> }} />
    expect(textOf(link)).toBe('Read the terms, Ada')
    expect(textOf(<Trans t={typed.t} i18nKey="nav.home" />)).toBe('Home')
    // The base key of a plural, and a key of a namespace that is loaded at run time.
    expect(textOf(<Trans t={t} i18nKey="items" values={{ count: 2 }} components={{ b: (children) => <b>{children}</b> }} />)).toBe('2 items')
    expect(textOf(<Trans t={t} i18nKey="shop:title" />)).toBe('shop:title')
    const either = (home: boolean): VNodeChild => <Trans t={t} i18nKey={home ? 'nav.home' : 'nav.about'} />
    expect(textOf(either(false))).toBe('About')
  })

  it('refuses a key that t does not have', () => {
    const { t } = typed
    // @ts-expect-error -- there is no such text
    void (<Trans t={t} i18nKey="nav.hoem" />)
    // @ts-expect-error -- `items_one` is a plural form, the key is `items`
    void (<Trans t={t} i18nKey="items_one" />)
    const key: string = 'nav.home'
    // @ts-expect-error -- any string may be a key that is not there
    void (<Trans t={t} i18nKey={key} />)
    // @ts-expect-error -- the key is still required
    void (<Trans t={t} />)
  })
})

describe('<Trans> with a plain t, or none', () => {
  it('a plain t takes any key', () => {
    const key: string = 'nav.home'
    expect(textOf(<Trans t={plain.t} i18nKey="any.key" />)).toBe('any.key')
    expect(textOf(<Trans t={plain.t} i18nKey={key} />)).toBe('Home')
    expect(textOf(<Trans t={(k: string) => `[${k}]`} i18nKey="any.key" />)).toBe('[any.key]')
    expect(textOf(<Trans t={(k) => `[${k}]`} i18nKey="any.key" />)).toBe('[any.key]')
  })

  it('without a t the instance of the provider answers, and any key is accepted', () => {
    const key: string = 'nav.about'
    const Inner = (): VNodeChild => {
      const { t } = useI18n()
      return <Trans t={t} i18nKey="nav.home" />
    }
    const page = (
      <I18nProvider value={plain}>
        <Trans i18nKey="nav.home" /> <Trans i18nKey={key} /> <Trans i18nKey="any.key" /> <Inner />
      </I18nProvider>
    )
    expect(textOf(page)).toBe('Home About any.key Home')
    // @ts-expect-error -- a key is text
    void (<Trans i18nKey={1} />)
  })

  it('the props have the same type as before for code that names them', () => {
    expectTypeOf<TransProps['i18nKey']>().toEqualTypeOf<string>()
    expectTypeOf<ExtractProps<typeof Trans>['i18nKey']>().toEqualTypeOf<string>()
    const Loud = (props: TransProps): VNodeChild => (
      <strong>
        <Trans {...props} />
      </strong>
    )
    expect(textOf(<Loud t={plain.t} i18nKey="nav.home" />)).toBe('Home')
  })
})
