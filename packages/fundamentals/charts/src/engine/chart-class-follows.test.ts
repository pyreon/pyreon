/** The class and the grid of a `<Chart>` follow a signal (`@pyreon/test-utils/follows`). */
import { h } from '@pyreon/core'
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { Bar, Chart, type ChartProps } from './grammar'

interface Day {
  day: string
  n: number
}

it('class', async () => {
  const props = { data: [{ day: 'Mon', n: 3 }, { day: 'Tue', n: 5 }], x: 'day', title: 'Tasks', children: h(Bar<Day>, { y: 'n', label: 'Done' }) }
  const found = await follows<ChartProps<Day>>(Chart<Day>, { class: ['chart', 'chart wide'] }, { props })
  expect(summary(found)).toEqual([])
})

it('facetColumns', async () => {
  const data = [{ day: 'Mon', n: 3 }, { day: 'Tue', n: 5 }]
  const props = { data, x: 'day', facet: 'day', children: h(Bar<Day>, { y: 'n' }) }
  const found = await follows<ChartProps<Day>>(Chart<Day>, { facetColumns: [1, 3] }, { props })
  expect(summary(found)).toEqual([])
})
