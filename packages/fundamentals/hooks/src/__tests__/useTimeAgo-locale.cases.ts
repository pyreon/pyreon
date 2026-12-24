/** `useTimeAgo` follows the locale source. Run in happy-dom and on the server. */
import { h, provideLocaleSource } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { expect, it } from 'vitest'
import type { UseTimeAgoOptions } from '../useTimeAgo'
import { useTimeAgo } from '../useTimeAgo'

const DAY = 86_400_000

/** One label per age (in ms), below a provider when there is a `locale`. */
export function page(ages: number[], locale?: () => string, options?: UseTimeAgoOptions): () => VNodeChild {
  const Label = (props: { age: number }) => h('i', null, useTimeAgo(Date.now() - props.age, options), '|')
  const labels = () => h('p', null, ...ages.map((age) => h(Label, { age })))
  const Provided = () => {
    provideLocaleSource({ locale })

    return h(labels, null)
  }

  return locale ? Provided : labels
}

export function localeCases(text: (page: () => VNodeChild) => Promise<string>): void {
  it.each([
    ['de', 'jetzt|vor 10 Sekunden|gestern|in 3 Tagen|'],
    ['cs', 'nyní|před 10 sekundami|včera|za 3 dny|'],
    ['en-GB', 'just now|10 seconds ago|yesterday|in 3 days|'],
    [undefined, 'just now|10 seconds ago|yesterday|in 3 days|'],
  ])('locale source %s: %s', async (locale, expected) => {
    // half a minute more, so the last label stays above three days
    const ages = [1000, 10_000, DAY, -3 * DAY - 30_000]
    expect(await text(page(ages, locale === undefined ? undefined : () => locale))).toBe(expected)
  })

  it('an own formatter wins over the locale source', async () => {
    const formatter = (value: number, unit: string) => `${value} ${unit}`
    expect(await text(page([DAY], () => 'de', { formatter }))).toBe('1 day|')
  })
}
