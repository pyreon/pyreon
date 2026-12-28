import type { Verdict } from '../content/model'
import { normalizeVerdict } from './verdict'

/** One bar: what was measured, the printed value, and the bar's length as a share of the longest one. */
export interface BarChartRow {
  name: string
  value: string
  share: number
  /** `own`: Pyreon. `reference`: a line to compare with (hand-written DOM code). `other`: everybody else. */
  kind: 'own' | 'other' | 'reference'
}

export interface BarChartGroup {
  title: string | undefined
  verdict: { tone: Verdict; label: string } | undefined
  rows: BarChartRow[]
}

/** A bar chart of the asset set as data: what the drawing says, without where it says it. */
export interface BarChart {
  /** What a bar means: "LOWER IS BETTER · ms". */
  scale: string
  title: string | undefined
  groups: BarChartGroup[]
  notes: string[]
}

interface Mark {
  classes: string[]
  y: number
}
interface Text extends Mark {
  text: string
}
interface Bar extends Mark {
  height: number
  width: number
  own: boolean
}

const attribute = (attributes: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1] ?? ''
const plain = (text: string) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').trim()
const markOf = (attributes: string): Mark => ({ classes: attribute(attributes, 'class').split(' '), y: Number(attribute(attributes, 'y')) })

function textsOf(body: string): Text[] {
  return [...body.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)].map(([, attributes = '', text = '']) => ({ ...markOf(attributes), text: plain(text) }))
}

function barsOf(body: string): Bar[] {
  return [...body.matchAll(/<rect\b([^>]*)\/>/g)].map(([, attributes = '']) => ({
    ...markOf(attributes),
    height: Number(attribute(attributes, 'height')),
    width: Number(attribute(attributes, 'width')),
    own: attribute(attributes, 'fill').startsWith('url('),
  }))
}

/** A label stands on the line of its bar: its baseline is inside the bar's height. */
const beside = (bar: Bar) => (text: Text) => text.y > bar.y && text.y <= bar.y + bar.height + 1

/**
 * Read a bar chart of the asset set (`media/benchmarks`, `media/compare`, `media/home/proof-*`), or undefined when the
 * drawing is not one. The numbers exist once, in the drawing: a phone shows them as a list (`BarList`).
 */
export function barChartOf(markup: string): BarChart | undefined {
  const drawn = markup.slice(markup.lastIndexOf('</defs>'))
  const chips: { y: number; tone: Verdict; label: string }[] = []
  const body = drawn.replace(/<g class="chip chip-(\w+)">([\s\S]*?)<\/g>/g, (_, tone: string, chip: string) => {
    const [label] = textsOf(chip)
    if (label) chips.push({ y: label.y, tone: normalizeVerdict(tone), label: label.text })

    return ''
  })
  const texts = textsOf(body)
  const bars = barsOf(body)
  const longest = Math.max(...bars.map((bar) => bar.width))
  const withClass = (name: string) => texts.filter((text) => text.classes.includes(name))
  const titles = withClass('lab').filter((text) => !text.classes.includes('m'))
  const names = [...withClass('lab').filter((text) => text.classes.includes('m')), ...withClass('tag')]
  const values = withClass('val')
  if (bars.length < 2 || names.length !== bars.length || values.length !== bars.length) return undefined

  const headings = titles.length > 0 ? titles : [undefined]
  const groups = headings.map((heading, i): BarChartGroup => {
    const from = heading?.y ?? 0
    const to = headings[i + 1]?.y ?? Infinity
    const chip = chips.find(({ y }) => (heading ? y === heading.y : true))

    return {
      title: heading?.text,
      verdict: chip && { tone: chip.tone, label: chip.label },
      rows: bars
        .filter((bar) => bar.y > from && bar.y < to)
        .map((bar) => ({
          name: names.find(beside(bar))?.text ?? '',
          value: values.find(beside(bar))?.text ?? '',
          share: bar.width / longest,
          kind: bar.own ? 'own' : bar.classes.includes('ref') ? 'reference' : 'other',
        })),
    }
  })
  if (groups.some((group) => group.rows.some((row) => row.name === '' || row.value === ''))) return undefined

  return { scale: withClass('eb')[0]?.text ?? '', title: withClass('ttl')[0]?.text, groups, notes: [...withClass('note'), ...withClass('cav')].map((note) => note.text) }
}
