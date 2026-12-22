import type { VNodeChild } from '@pyreon/core'
import { I18nProvider } from '@pyreon/i18n'
import { i18n } from '../lib/i18n'

export default function Layout(props: { children?: VNodeChild }) {
  return <I18nProvider value={i18n}>{props.children}</I18nProvider>
}
