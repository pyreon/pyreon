import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A caption (`cav`: the run, the machine and the day; `note`: what is and is
 * not claimed) is set in JetBrains Mono, whose characters are all 0.6 em wide.
 * So its width is known without a browser, and a text that is wider than the
 * drawing loses its end on the page: an SVG cuts what lies outside its box.
 */
const MEDIA = join(import.meta.dirname, '..', 'media')
const ADVANCE = 0.6

const files = (readdirSync(MEDIA, { recursive: true }) as string[]).filter((f) => f.endsWith('.svg'))
const decode = (s: string) => s.replace(/&(?:lt|gt|quot|amp|#\d+);/g, '_')

const captions = files.flatMap((file) => {
  const svg = readFileSync(join(MEDIA, file), 'utf8')
  const width = Number(/viewBox="0 0 ([\d.]+) /.exec(svg)?.[1])
  return [...svg.matchAll(/<text class="m (cav|note)" x="([\d.]+)" y="[\d.]+">([^<]*)<\/text>/g)].map((m) => {
    const size = Number(new RegExp(`\\.${m[1]}\\{[^}]*font-size:([\\d.]+)px`).exec(svg)?.[1])
    return { file, text: m[3]!, right: Number(m[2]) + decode(m[3]!).length * size * ADVANCE, width }
  })
})

describe('captions of the site pictures', () => {
  it('are found, with a size and a drawing width each', () => {
    expect(captions.length).toBeGreaterThan(40)
    expect(captions.filter((c) => !(c.right > 0 && c.width > 0))).toEqual([])
  })

  it('end inside their drawing', () => {
    expect(captions.filter((c) => c.right > c.width).map((c) => `${c.file}: "${c.text}" ends at ${Math.round(c.right)} of ${c.width}`)).toEqual([])
  })
})
