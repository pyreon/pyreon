import { formatNumber } from '@pyreon/format'
import { useRoute } from '@pyreon/router'
import { i18n } from '../lib/i18n'

// Waits `?d=` ms before rendering, so concurrent requests interleave.
export default async function About() {
  const delay = Number(useRoute()().query.d ?? 0)
  await new Promise((r) => setTimeout(r, delay))

  return <p id="out">{() => `${i18n.t('hello')}|${formatNumber(1234.5)}|${i18n.locale()}`}</p>
}
