/** The components follow a signal behind their props (`@pyreon/test-utils/follows`), also behind the `style` of the element. */
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { DateTime, type DateTimeProps, Num, type NumProps, RelativeTime, type RelativeTimeProps } from '../components'

const RED = 'color: red'
const BLUE = { color: 'blue' }

it('Num', async () => {
  const props = { value: 0.5, locale: 'en', class: 'number' }
  const found = await follows<NumProps & { style: unknown }>(
    Num,
    { value: [1, 2], kind: ['percent', 'compact'], locale: ['en', 'cs'], class: ['number', 'number wide'], style: { values: [RED, BLUE], with: { tabular: true } }, tabular: [false, true], isolate: [false, true] },
    { props },
  )
  expect(summary(found)).toEqual([])
})

it('DateTime', async () => {
  const found = await follows<DateTimeProps & { style: unknown }>(
    DateTime,
    { value: ['2026-11-18', '2026-12-30'], format: ['short', 'long'], style: [RED, BLUE], isolate: [false, true] },
    { props: { value: '2026-11-18', kind: 'date', locale: 'en' } },
  )
  expect(summary(found)).toEqual([])
})

it('RelativeTime', async () => {
  const found = await follows<RelativeTimeProps & { style: unknown }>(
    RelativeTime,
    { style: [RED, BLUE], isolate: [false, true] },
    { props: { value: '2026-11-18', locale: 'en' } },
  )
  expect(summary(found)).toEqual([])
})
