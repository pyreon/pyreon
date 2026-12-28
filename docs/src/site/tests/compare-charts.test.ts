import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ComparePage } from '../content/types-site'

const SITE = join(import.meta.dirname, '..')
const page = (id: string) => JSON.parse(readFileSync(join(SITE, `content/pages/compare/${id}.json`), 'utf8')) as ComparePage
const chart = (id: string) => readFileSync(join(SITE, `media/compare/${id}.svg`), 'utf8')
const daysOf = (text: string) => [...new Set(text.match(/\d{4}-\d{2}-\d{2}/g))].sort()
const titlesOf = (svg: string) => [...svg.matchAll(/<text class="lab"[^>]*>([^<]*)<\/text>/g)].map(([, title = '']) => title)

describe.each(['react', 'solid', 'svelte', 'vue'])('the chart of /compare/%s', (id) => {
  it('has the titles of the rows it draws, in the order of the table', () => {
    const rows = page(id).table.rows.map((row) => row.chartTitle ?? row.topic)
    const drawn = titlesOf(chart(id))
    expect(drawn.length).toBeGreaterThan(5)
    expect(rows.filter((title) => drawn.includes(title))).toEqual(drawn)
  })

  it('names one measurement over each pair of bars', () => {
    expect(titlesOf(chart(id)).filter((title) => title.includes(' / '))).toEqual([])
  })

  it('says between which days its rows were measured', () => {
    const drawn = titlesOf(chart(id))
    const sources = page(id).table.rows.filter((row) => drawn.includes(row.chartTitle ?? row.topic)).map((row) => row.source)
    const days = daysOf(sources.join(' '))
    expect(chart(id)).toContain(`measured between ${days[0]} and ${days.at(-1)} · `)
  })
})

describe('the sentence above the comparison table', () => {
  const measured = (id: string) => page(id).table.rows.filter((row) => /BENCHMARKS/.test(row.source ?? ''))

  it('names every day the rows against React were measured on, and no other', () => {
    expect(daysOf(page('react').table.note ?? '')).toEqual(daysOf(measured('react').map((row) => row.source).join(' ')))
  })

  it('counts the measured rows Solid wins', () => {
    const words = ['none', 'one', 'two', 'three', 'four', 'five', 'six']
    const lost = measured('solid').filter((row) => row.verdict === 'rival').length
    expect(page('solid').table.note).toContain(`it wins ${words[lost]} of the measured rows`)
  })
})
