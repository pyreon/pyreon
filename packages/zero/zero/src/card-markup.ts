// ─── card-markup.ts ─────────────────────────────────────────────────────────
//
// Internal: what `renderToString` gives for a route's OG card, as the markup of
// a picture. No line of a 1200 px card shows more than a few hundred
// characters.

import { escapeXml, xmlCharacters } from './xml'

/** The characters of one run of text that are kept. */
const MOST_IN_A_RUN = 500
/** The characters of all texts of a card. */
const MOST_IN_A_CARD = 2000
/** The emoji of a card: a grid of 5 by 6 squares fits. */
const MOST_EMOJI = 30

// The pieces of the markup. Each one is read where the last one ended.
const LEFT_OUT = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>/y
const CDATA = /<!\[CDATA\[([\s\S]*?)\]\]>/y
const TAG = /<(?:"[^"]*"|'[^']*'|[^"'<>])*>/y
/** A tag that begins a style, with its name. */
const STYLE = /^<((?:[\w.-]+:)?style)(?:\s[\s\S]*)?(?<!\/)>$/
const TEXT = /[^<]+/y
/** An entity is one character. */
const CHARACTER = /&[^&;]*;|[^&]/y
/** A character that is written as its number. */
const NUMBER = /&#(?:(\d+)|x([\da-fA-F]+));/g
/**
 * A flag is one emoji, a keycap is its end, and a family is as many as it has
 * members. Every picture has a character that is counted by itself, so what is
 * left out never makes one more of its neighbours.
 */
const EMOJI = /[\u{1F1E6}-\u{1F1FF}]{2}|[\p{Emoji_Presentation}\p{Extended_Pictographic}]|\u20E3/gu

/** `text` with the characters that XML has, each one written as itself. */
const plainText = (text: string): string =>
  xmlCharacters(text).replace(NUMBER, (_entity, decimal: string | undefined, hex: string) => {
    const code = Number(decimal ?? `0x${hex}`)

    return code > 0x10ffff ? '' : escapeXml(String.fromCodePoint(code))
  })

/**
 * The card's markup with each run of text at most {@link MOST_IN_A_RUN} and all
 * of them together at most {@link MOST_IN_A_CARD} characters long, with the
 * first {@link MOST_EMOJI} emoji, without comments and without characters that
 * XML does not have. `<style>` and attributes are kept as they are.
 *
 * Markup that is not XML is left alone from that place on: `sharp` says what is
 * wrong with it.
 */
export function cardMarkup(markup: string): string {
  let at = 0
  let left = MOST_IN_A_CARD
  let emoji = 0
  let out = ''
  let text = ''

  const read = (piece: RegExp): RegExpExecArray | null => {
    piece.lastIndex = at
    const found = piece.exec(markup)
    if (found) at = piece.lastIndex

    return found
  }

  const endOfText = (): void => {
    text = plainText(text)
    const blank = text.trim() === ''
    const most = blank ? MOST_IN_A_RUN : Math.min(MOST_IN_A_RUN, left)
    let count = 0
    let end = 0
    for (CHARACTER.lastIndex = 0; count < most && CHARACTER.test(text); count++) end = CHARACTER.lastIndex
    // Fewer than allowed: that was all, or an `&` that is no entity.
    const kept = count < most ? text : text.slice(0, end)
    out += kept.replace(EMOJI, (one) => (emoji++ < MOST_EMOJI ? one : ''))
    if (!blank) left -= count
    text = ''
  }

  while (at < markup.length) {
    // A comment does not end a text, and CDATA is text.
    if (read(LEFT_OUT)) continue
    const cdata = read(CDATA)
    if (cdata) {
      text += escapeXml(cdata[1]!)
      continue
    }
    const words = read(TEXT)
    if (words) {
      text += words[0]
      continue
    }
    endOfText()
    const tag = read(TAG)
    const style = tag && STYLE.exec(tag[0])
    const next = style ? markup.indexOf(`</${style[1]}`, at) : at
    if (!tag || next < 0) return xmlCharacters(out + (tag?.[0] ?? '') + markup.slice(at))
    out += tag[0] + markup.slice(at, next)
    at = next
  }
  endOfText()

  return xmlCharacters(out)
}
