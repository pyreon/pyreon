import { createI18n } from '@pyreon/i18n'
import { signal } from '@pyreon/reactivity'

/**
 * Choose a language: every text that calls `t()` changes, and nothing is built again.
 * Then change the number: `t()` picks the right plural form, and Czech has three of them here.
 */
export default function I18nSwitchLocaleTranslate() {
  const count = signal(1)
  const i18n = createI18n({
    locale: 'en',
    fallbackLocale: 'en',
    messages: {
      en: {
        hello: 'Hello, {{name}}!',
        letters_one: '{{count}} letter',
        letters_other: '{{count}} letters',
      },
      de: {
        hello: 'Hallo, {{name}}!',
        letters_one: '{{count}} Brief',
        letters_other: '{{count}} Briefe',
      },
      cs: {
        hello: 'Ahoj, {{name}}!',
        letters_one: '{{count}} dopis',
        letters_few: '{{count}} dopisy',
        letters_other: '{{count}} dopisů',
      },
    },
  })

  return (
    <div class="col">
      <div class="row">
        <label class="row">
          Language
          <select value={i18n.locale()} onChange={(e) => i18n.locale.set(e.currentTarget.value)}>
            <option value="en">English</option>
            <option value="de">Deutsch</option>
            <option value="cs">Čeština</option>
          </select>
        </label>
        <button disabled={count() === 0} onClick={() => count.update((n) => n - 1)}>
          One less
        </button>
        <button onClick={() => count.update((n) => n + 1)}>One more</button>
      </div>
      <div class="card" lang={i18n.locale()}>
        <strong>{i18n.t('hello', { name: 'Ada' })}</strong>
        <div>{i18n.t('letters', { count: count() })}</div>
      </div>
    </div>
  )
}
