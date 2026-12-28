import '../ui-init'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { PyreonUI } from '@pyreon/ui-core'
import { describe, expect, it } from 'vitest'
import { barChartOf } from '../kit/bar-chart'
import { BarList } from '../kit/bars'
import { StatCard } from '../kit/stat'
import { Diagram } from '../kit/story'
import { siteTheme } from '../theme'

const MEDIA = join(import.meta.dirname, '../media')
const read = (file: string) => readFileSync(join(MEDIA, file), 'utf8')
const drawings = (readdirSync(MEDIA, { recursive: true }) as string[]).map((file) => file.replaceAll('\\', '/')).filter((file) => file.endsWith('.svg'))
const charts = drawings.filter((file) => /^(benchmarks|compare)\/|^home\/proof-|^why\/performance/.test(file) && /<text class="m val/.test(read(file)))
const render = (node: ReturnType<typeof h>) => renderToString(h(PyreonUI, { theme: siteTheme, mode: 'dark' }, node))
const textOf = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '\n').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')

describe('a bar chart of the asset set', () => {
  it.each(charts)('%s: the list has every name, value and verdict of the drawing, in its order and on its scale', (file) => {
    const svg = read(file)
    const chart = barChartOf(svg)
    const rows = chart?.groups.flatMap((group) => group.rows) ?? []
    const drawn = (pattern: RegExp) => [...svg.matchAll(pattern)].map(([, text = '']) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>'))
    expect(rows.map((row) => row.value)).toEqual(drawn(/<text class="m val[^"]*"[^>]*>([^<]*)</g))
    expect(rows.map((row) => row.name)).toEqual(drawn(/<text class="m (?:lab|tag)[^"]*"[^>]*>([^<]*)</g))
    expect(chart?.groups.flatMap((group) => (group.verdict ? [group.verdict.tone] : []))).toEqual(drawn(/class="chip chip-(\w+)"/g))
    expect([chart?.scale, ...(chart?.notes ?? [])]).toEqual(drawn(/<text class="m (?:eb|note|cav)"[^>]*>([^<]*)</g))

    const bars = svg.slice(svg.lastIndexOf('</defs>')).replace(/<g class="chip[\s\S]*?<\/g>/g, '')
    const widths = [...bars.matchAll(/<rect [^>]*?width="([\d.]+)"/g)].map(([, width]) => Number(width))
    const longest = Math.max(...widths)
    expect(rows.map((row) => row.share)).toEqual(widths.map((width) => width / longest))
  })

  it('covers the charts of the benchmarks, the comparisons and the home page', () => {
    expect(charts.length).toBeGreaterThan(20)
  })

  it('keeps a value with its name, and the length of the bars', () => {
    const [ten] = barChartOf(read('benchmarks/ssr.svg'))?.groups ?? []
    expect(ten?.title).toBe('Compiled SSR, 10 rows')
    expect(ten?.rows.map((row) => row.name)).toEqual(['Pyreon', 'Vue 3', 'Svelte 5', 'React 19'])
    expect(ten?.rows.map((row) => row.kind)).toEqual(['own', 'other', 'other', 'other'])
    expect(ten?.rows[0]!.share).toBeLessThan(ten!.rows[3]!.share)
  })

  it('reads no other drawing as a bar chart', () => {
    expect(barChartOf(read('illustrations/404.svg'))).toBeUndefined()
    expect(barChartOf(read('home/runs-once-tree.svg'))).toBeUndefined()
    expect(barChartOf(read('migrate/react.svg'))).toBeUndefined()
  })

  it('is text on a phone, in the order of the drawing', async () => {
    const chart = barChartOf(read('compare/solid.svg'))!
    const packed = (text: string) => text.replace(/\s+/g, '')
    const told = chart.groups.flatMap((group) => [group.title, group.verdict?.label, ...group.rows.flatMap((row) => [row.name, row.value])])
    const text = packed(textOf(await render(<BarList chart={chart} />)))
    expect(text).toBe(packed([chart.scale, chart.title, ...told, ...chart.notes].join('')))
    expect(text).toContain('SOLIDAHEAD')
  })

  it('keeps each day of its footnote on one line', async () => {
    const html = await render(<BarList chart={barChartOf(read('compare/react.svg'))!} />)
    const kept = [...html.matchAll(/"StatNoBreak">([^<]*)</g)].map(([, text]) => text)
    expect(kept).toEqual(['2026-11-05', '2026-12-24'])
  })

  it('stands beside the drawing in a figure, and any other drawing stands alone', async () => {
    expect(await render(<Diagram svg={read('why/performance.svg')} />)).toContain('data-bars')
    expect(await render(<Diagram svg={read('migrate/react.svg')} />)).not.toContain('data-bars')
  })

  it('leaves out the line of a stat card that its footnote states already', async () => {
    const chart = { svg: read('home/proof-charts.svg'), file: 'home/proof-charts.svg' }
    const card = async (note: string) => textOf(await render(<StatCard stat="8.7×" label="faster charts" note={note} chart={chart} />))
    expect((await card('one run, 2026-11-05')).match(/one run/g)).toHaveLength(1)
    expect(await card('one run, 2026-11-06')).toContain('one run, ')
    expect(await card('two runs')).toContain('two runs')
  })

  it('is read out in a stat card, where some of its figures stand nowhere else', async () => {
    const html = await render(<StatCard stat="8.7×" label="faster charts" chart={{ svg: read('home/proof-charts.svg'), file: 'home/proof-charts.svg' }} />)
    const list = html.slice(0, html.indexOf('data-bars'))
    expect(textOf(html)).toContain('37.95 ms')
    expect(list).not.toContain('aria-hidden')
  })
})
