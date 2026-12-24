import { h } from '@pyreon/core'
import { Meta } from '@pyreon/zero'
import { faviconLinks } from '@pyreon/zero/favicon'
import { ogImagePath } from '@pyreon/zero/og-image'

const i18n = { locales: ['en', 'de'], defaultLocale: 'en' }
const favicon = { source: 'src/icon.svg', locales: { de: { source: 'src/icon-de.svg' } } }

export default function About() {
  return h(
    'main',
    null,
    h(Meta, { title: 'About', origin: 'https://site.example', image: ogImagePath('card'), i18n }),
    ...faviconLinks('de', favicon).map((link) => h('link', { ...link, id: `helper ${link.href}` })),
  )
}
