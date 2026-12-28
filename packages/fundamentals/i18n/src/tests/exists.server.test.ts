// @vitest-environment node
/** NODE environment: a render on a server reads `exists()` once and must leave nothing behind on the shared instance. */
import { h, Show } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { createI18n } from '../index'

describe('exists() in a render on a server', () => {
  it('answers, and leaves no subscription behind', async () => {
    expect(typeof document).toBe('undefined')
    const i18n = createI18n({
      locale: 'en',
      messages: { en: { items_one: 'x', items_other: 'x' }, de: {} },
    })
    let reads = 0
    const has = () => {
      reads++
      return i18n.exists('items')
    }
    const change = (locale: string) => {
      i18n.locale.set(locale)
      i18n.addMessages('en', { [`added_${locale}`]: 'x' })
    }

    expect(await renderToString(h(Show, { when: has }, h('p', null, 'shown')))).toContain(
      '<p>shown</p>',
    )
    const afterRender = reads
    expect(afterRender).toBeGreaterThan(0)
    expect(i18n.locale.debug().subscriberCount).toBe(0)
    change('de')
    expect(reads).toBe(afterRender)

    // The same reader in an effect does subscribe, so the two checks above can fail.
    const fx = effect(() => void has())
    expect(i18n.locale.debug().subscriberCount).toBe(1)
    change('en')
    expect(reads).toBe(afterRender + 3)
    fx.dispose()
    expect(i18n.locale.debug().subscriberCount).toBe(0)
  })
})
