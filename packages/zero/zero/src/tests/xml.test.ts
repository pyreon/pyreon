/** Text that zero writes into a feed, a sitemap or a picture stays text, whatever is in it. */
import { describe, expect, it } from 'vitest'
import { buildTextOverlaySvg } from '../og-image-render'
import { generateSitemap } from '../seo'
import { generateRssFeed } from '../seo-rss'
import { escapeXml, xmlCharacters } from '../xml'

/** A tab and an emoji are text; the others are not in XML at all. */
const ODD = 'a\u0000b\u000Bc\u001Fd\uD800e\uFFFEf\uFFFFg\th\u{1F600}'
const CLEAN = 'abcdefg\th\u{1F600}'

describe('escapeXml', () => {
  it('keeps every character of XML and leaves the others out', () => {
    expect(xmlCharacters(ODD)).toBe(CLEAN)
    expect(xmlCharacters('\t\n\r \u007F\uD7FF\uE000\uFFFD\u{10000}\u{10FFFF}')).toBe('\t\n\r \u007F\uD7FF\uE000\uFFFD\u{10000}\u{10FFFF}')
  })

  it('escapes what markup is made of', () => {
    expect(escapeXml(`<a b="c" d='e'>&\u0001`)).toBe('&lt;a b=&quot;c&quot; d=&apos;e&apos;&gt;&amp;')
  })
})

describe('text with any character in it', () => {
  it('in a feed', () => {
    const xml = generateRssFeed({
      origin: 'https://a.test',
      title: ODD,
      description: ODD,
      items: [{ title: ODD, link: '/a', description: ODD, content: `<p>${ODD}</p>`, author: ODD, categories: [ODD] }],
    } as never)
    expect(xmlCharacters(xml)).toBe(xml)
    expect(xml).toContain(`<title>${CLEAN}</title>`)
    expect(xml).toContain(`<p>${CLEAN}</p>`)
  })

  it('in a sitemap', () => {
    const xml = generateSitemap(['posts/a\u000Bb.tsx'], { origin: 'https://a.test' } as never)
    expect(xml).toContain('<loc>')
    expect(xmlCharacters(xml)).toBe(xml)
  })

  it('in the layers of an OG image', () => {
    const svg = buildTextOverlaySvg([{ text: ODD, color: `red" x="${ODD}`, fontWeight: '7<0' }], 100, 50, 'en')
    expect(xmlCharacters(svg)).toBe(svg)
    expect(svg).toContain(`>${CLEAN}</tspan>`)
    expect(svg).toContain(`fill="red&quot; x=&quot;${CLEAN}" `)
    expect(svg).toContain('font-weight="7&lt;0"')
  })
})
