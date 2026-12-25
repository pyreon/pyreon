import { h } from '@pyreon/core'
import { providerCases } from '@pyreon/test-utils/provider-cases'
import { I18nProvider } from '../context'
import { createI18n } from '../create-i18n'

providerCases('<I18nProvider>', (children) => h(I18nProvider, { value: createI18n({ locale: 'en', messages: {} }) }, children))
