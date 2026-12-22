import { I18nProvider } from '@pyreon/i18n'
import { RouterView } from '@pyreon/router'
import { i18n } from '../lib/i18n'

export function layout() {
  return (
    <I18nProvider value={i18n}>
      <RouterView />
    </I18nProvider>
  )
}
