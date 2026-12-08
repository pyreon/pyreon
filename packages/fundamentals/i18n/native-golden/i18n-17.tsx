import { createI18n, matchLocale, preferredLocales } from '@pyreon/i18n'
import { Button, Stack, Text } from '@pyreon/primitives'

// #4966: the starting locale picked from the device's preferred list.
const SUPPORTED = ['en', 'cs', 'pt-BR']

export function App() {
  const i18n = createI18n({
    locale: matchLocale(preferredLocales(), ['en', 'cs', 'pt-BR'], 'en'),
    messages: { en: { hi: 'Hi' }, cs: { hi: 'Ahoj' }, 'pt-BR': { hi: 'Olá' } },
    fallbackLocale: 'en',
  })
  const tags = preferredLocales()
  return (
    <Stack>
      <Text>{i18n.t('hi')}</Text>
      <Text>{tags.join(', ')}</Text>
      <Button onPress={() => i18n.locale.set(matchLocale(['cs'], SUPPORTED, 'en'))}>Czech</Button>
    </Stack>
  )
}
