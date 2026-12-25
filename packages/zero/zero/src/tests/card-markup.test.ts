/** The markup of a route's OG card: which texts are cut, and what is never touched. */
import { describe, expect, it } from 'vitest'
import { cardMarkup } from '../card-markup'

const a = (count: number): string => 'a'.repeat(count)
const quotes = (count: number): string => '&quot;'.repeat(count)

describe('cardMarkup', () => {
  it.each([
    ['a text of 500 characters', `<text>${a(500)}</text>`],
    ['500 entities, each one character', `<text>${quotes(500)}</text>`],
    ['a long style, also with a prefix', `<style>${a(9000)} a > b</style><svg:style type="a>b">${a(9000)}</svg:style >`],
    ['a long attribute with a ">" in it', `<path d="${a(9000)}>" id='${a(9000)}>"'/>`],
    ['a card without a text', '<rect width="1"/>'],
    ['more indentation than text is allowed', `<g>${`\n${' '.repeat(80)}<text>a</text>`.repeat(100)}</g>`],
  ])('keeps %s', (_what, markup) => {
    expect(cardMarkup(`<svg>${markup}</svg>`)).toBe(`<svg>${markup}</svg>`)
  })

  it.each([
    ['at 500 characters', a(501), a(500)],
    ['at 500 entities, and none in half', quotes(501), quotes(500)],
    ['without half an emoji', `${a(499)}\u{1F600}b`, a(499)],
    ['as one when a comment is in it', `${a(300)}<!----><!--$-->${a(300)}`, a(500)],
    ['as one when an instruction is in it', `${a(300)}<?a it's?>${a(300)}`, a(500)],
    ['as one with the CDATA in it', `${a(300)}<![CDATA[<b>]]>${a(300)}`, `${a(300)}&lt;b&gt;${a(197)}`],
    ['of nothing but spaces', ' '.repeat(9000), ' '.repeat(500)],
  ])('cuts a text %s', (_what, text, kept) => {
    expect(cardMarkup(`<svg><text>${text}</text></svg>`)).toBe(`<svg><text>${kept}</text></svg>`)
  })

  it.each(['</style>', '<style/>', '<style />', '<style-x>', '<title>', '<desc>', '<tspan x="a>b">'])('cuts the text after %s', (tag) => {
    const before = tag === '</style>' ? '<style>a' : ''
    expect(cardMarkup(`<svg>${before}${tag}${a(501)}</svg>`)).toBe(`<svg>${before}${tag}${a(500)}</svg>`)
  })

  it('keeps 2000 characters of a card, and every element', () => {
    const markup = cardMarkup(`<svg>${`<text>${a(300)}</text>`.repeat(20)}</svg>`)
    expect(markup.match(/a+/g)!.map((text) => text.length)).toEqual([...Array.from({ length: 6 }, () => 300), 200])
    expect(markup.match(/<text>/g)).toHaveLength(20)
  })

  it('keeps the first 30 emoji of a card, and every word', () => {
    const faces = (count: number): string => '\u{1F600}'.repeat(count)
    const card = (first: string, second: string): string => `<svg><text>${first}</text><text>${second}</text></svg>`
    expect(cardMarkup(card(`${faces(20)} a`, `${faces(10)} b`))).toBe(card(`${faces(20)} a`, `${faces(10)} b`))
    expect(cardMarkup(card(`${faces(20)} a`, `${faces(11)} b`))).toBe(card(`${faces(20)} a`, `${faces(10)} b`))
    // A flag and a keycap are one, also when they are the last ones. The digit of a keycap too many stays a digit.
    expect(cardMarkup(card(faces(28), '\u{1F1E8}\u{1F1FF}7\uFE0F\u20E3\u{1F1E8}\u{1F1FF}8\uFE0F\u20E3 9 #1'))).toBe(
      card(faces(28), '\u{1F1E8}\u{1F1FF}7\uFE0F\u20E38\uFE0F 9 #1'),
    )
    expect(cardMarkup(`<svg><style>${faces(40)}</style><text>${faces(1)}</text></svg>`)).toContain(`<text>${faces(1)}</text>`)
  })

  it.each([
    ['a keycap around another emoji', '7\u{1F600}\uFE0F\u20E3', /[0-9]\uFE0F?\u20E3/gu],
    ['a keycap around a character that XML does not have', '7\u0001\uFE0F\u20E3', /[0-9]\uFE0F?\u20E3/gu],
    ['two halves around another emoji', '\uD83D\u{1F600}\uDE00', /\u{1F600}/gu],
    ['two halves around a character that XML does not have', '\uD83D\u0001\uDE00', /\u{1F600}/gu],
    ['a flag around another emoji', '\u{1F1E8}\u{1F600}\u{1F1FF} ', /[\u{1F1E6}-\u{1F1FF}]{2}/gu],
  ])('makes no more than 30 of %s', (_what, part, emoji) => {
    const texts = `<text>${part.repeat(60)}</text>`.repeat(4)
    expect(cardMarkup(`<svg>${texts}</svg>`).match(emoji)?.length ?? 0).toBeLessThanOrEqual(30)
  })

  it('reads a character that is written as its number', () => {
    const read = (text: string): string => cardMarkup(`<text>${text}</text>`).slice('<text>'.length, -'</text>'.length)
    expect(read('&#x1F600;&#128512;'.repeat(20))).toBe('\u{1F600}'.repeat(30))
    expect(read('&#60;&#x3c;&#39;&#38;#55;&#55;')).toBe('&lt;&lt;&apos;&amp;#55;7')
    // The numbers of characters that XML does not have, also when one gets its end from what is left out.
    expect(read('a&#1;&#xD83D;&#xDE00;&#x110000;&#5\u00015;b')).toBe('a7b')
  })

  it('leaves markup that is no XML to sharp', () => {
    for (const markup of ['<svg><text>a & b</text></svg>', '<svg><text>a</text', '<svg><a b="></svg>', '<svg><!-- a</svg>']) expect(cardMarkup(markup)).toBe(markup)
  })

  it('reads long markup of any kind once', () => {
    const start = performance.now()
    for (const part of ['<a', '<"', "<'\"", '&', '&a', '&#1', '<style>', '<!--', '<![CDATA[', '<?', '<a>', '&amp;', ' ', '"', '\u{1F600}']) cardMarkup(part.repeat(100_000))
    expect(performance.now() - start).toBeLessThan(5000)
  })
})
