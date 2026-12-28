import { Show } from '@pyreon/core'
import { computed, effect, untrack } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { createI18n } from '../index'
import type { InterpolationValues, TranslationDictionary } from '../index'

const CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'] as const

const withMessages = (messages: TranslationDictionary) =>
  createI18n({ locale: 'en', messages: { en: messages } })

function render(node: Parameters<typeof mount>[0]): { text: () => string; unmount: () => void } {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const unmount = mount(node, el)

  return { text: () => el.textContent ?? '', unmount }
}

describe('exists() finds every text that t() finds', () => {
  it.each(CATEGORIES)('a key that has only the plural form _%s exists', (category) => {
    const i18n = withMessages({ [`items_${category}`]: 'x', cart: { [`rows_${category}`]: 'x' } })

    expect(i18n.exists('items')).toBe(true)
    expect(i18n.exists('cart.rows')).toBe(true)
    expect(i18n.exists('item')).toBe(false)
  })

  it('a suffix that is not a plural category is another key', () => {
    const i18n = withMessages({
      items_list: 'x',
      items_male: 'x',
      items_0: 'x',
      items: { one: 'x' },
    })

    expect(i18n.exists('items')).toBe(false)
  })

  it('with a count the answer is the one t() gives', () => {
    const i18n = withMessages({
      few_only: { n_few: 'x' },
      zero_only: { n_zero: 'x' },
      both: { n_one: 'x', n_other: 'x' },
      base: { n: 'x' },
      friend_male: 'x',
      guest_female_one: 'x',
    })
    const keys = ['few_only.n', 'zero_only.n', 'both.n', 'base.n', 'friend', 'guest', 'none']
    const values: InterpolationValues[] = [
      { count: 0 },
      { count: 1 },
      { count: 5 },
      { count: 1, context: 'male' },
      { count: 1, context: 'female' },
      { count: 5, context: 'female' },
    ]
    const answers = (of: (key: string, v: InterpolationValues) => boolean) =>
      keys.map((key) => `${key}: ${values.map((v) => (of(key, v) ? 'yes' : 'no')).join(' ')}`)

    expect(answers(i18n.exists)).toEqual(answers((key, v) => i18n.t(key, v) !== key))
    expect(answers(i18n.exists)).toEqual([
      'few_only.n: no no no no no no',
      'zero_only.n: yes no no no no no',
      'both.n: yes yes yes yes yes yes',
      'base.n: yes yes yes yes yes yes',
      'friend: no no no yes no no',
      'guest: no no no no yes no',
      'none: no no no no no no',
    ])
  })

  it('a context counts when it is given, also for a text that has only plural forms', () => {
    const i18n = withMessages({ friend_male: 'x', guest_female_one: 'x' })

    expect(i18n.exists('friend')).toBe(false)
    expect(i18n.exists('friend', { context: 'male' })).toBe(true)
    expect(i18n.exists('friend', { context: 'female' })).toBe(false)
    expect(i18n.exists('guest', { context: 'female' })).toBe(true)
    expect(i18n.exists('guest', { context: 'male' })).toBe(false)
  })

  it('finds a plural form in a namespace, a fallback locale and a base language', () => {
    const i18n = createI18n({
      locale: 'de-AT',
      fallbackLocale: 'en',
      messages: { de: { tage_other: 'x' }, en: { items_other: 'x' } },
    })
    i18n.addMessages('en', { rows_one: 'x' }, 'admin')

    expect(i18n.exists('tage')).toBe(true)
    expect(i18n.exists('items')).toBe(true)
    expect(i18n.exists('admin:rows')).toBe(true)
    expect(i18n.exists('rows')).toBe(false)
  })
})

describe('exists() is reactive like t()', () => {
  it('<Show when> follows a language switch', () => {
    const i18n = createI18n({ locale: 'en', messages: { en: { promo: 'x' }, de: {} } })
    const view = render(<Show when={() => i18n.exists('promo')}>shown</Show>)

    expect(view.text()).toBe('shown')
    i18n.locale.set('de')
    expect(view.text()).toBe('')
    i18n.locale.set('en')
    expect(view.text()).toBe('shown')
    view.unmount()
  })

  it('<Show when> follows a namespace that loads later', async () => {
    const i18n = createI18n({
      locale: 'en',
      loader: async () => ({ rows_one: 'x', rows_other: 'x' }),
    })
    const view = render(<Show when={() => i18n.exists('admin:rows')}>shown</Show>)

    expect(view.text()).toBe('')
    await i18n.loadNamespace('admin')
    expect(view.text()).toBe('shown')
    view.unmount()
  })

  it('a computed follows messages that are added', () => {
    const i18n = withMessages({})
    const has = computed(() => i18n.exists('promo'))

    expect(has()).toBe(false)
    i18n.addMessages('en', { promo: 'x' })
    expect(has()).toBe(true)
  })

  it('inside untrack it follows neither', async () => {
    const i18n = createI18n({
      locale: 'en',
      messages: { en: { promo: 'x' }, de: {} },
      loader: async () => ({ title: 'x' }),
    })
    const seen: boolean[][] = []
    const fx = effect(() => {
      seen.push(untrack(() => [i18n.exists('promo'), i18n.exists('admin:title')]))
    })

    i18n.locale.set('de')
    await i18n.loadNamespace('admin')
    expect(seen).toEqual([[true, false]])
    expect(untrack(() => [i18n.exists('promo'), i18n.exists('admin:title')])).toEqual([false, true])
    fx.dispose()
  })
})
