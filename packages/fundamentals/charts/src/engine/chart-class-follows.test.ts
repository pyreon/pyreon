/** The class of a `<Chart>` follows a signal (`@pyreon/test-utils/follows`). */
import { h } from '@pyreon/core'
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import type { ChartProps } from './Chart'
import { Bar, Chart } from './grammar'

interface Day {
  day: string
  n: number
}

it('class', async () => {
  const props = { data: [{ day: 'Mon', n: 3 }, { day: 'Tue', n: 5 }], x: 'day', title: 'Tasks', children: h(Bar<Day>, { y: 'n', label: 'Done' }) }
  const found = await follows<ChartProps<Day>>(Chart<Day>, { class: ['chart', 'chart wide'] }, { props })
  expect(summary(found)).toEqual([])
})
