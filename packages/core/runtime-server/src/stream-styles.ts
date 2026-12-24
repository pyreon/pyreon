/**
 * The styles of a streamed page. They all end up in the `<head>`, where a page
 * that is rendered as one string has them: hydration removes from the app's
 * container what no component claims, and the content of a late boundary needs
 * its styles until its code is there.
 *
 * What the render used up to its first flush goes out with the head
 * (`_streamHeadStyles`). What comes later is written in front of the content
 * that uses it, and the swap helper moves it (`MOVE_STYLES`) before that
 * content shows. Without JavaScript it stays, and applies, where it is.
 *
 * Lives in its own module so `@pyreon/runtime-server/internal` can export the
 * part for the head without the renderer.
 */
import { styleText } from './style-text'

/** Marks the styler's own tag, which the client takes over and adds its rules to. */
const RULES = 'data-pyreon-styler'
/** Marks the tag of the theme's root variables, which the client takes over too. */
const VARIABLES = 'data-pyreon-vars'
const STREAMED = 'data-pyreon-stream'

/**
 * `@pyreon/styler` puts it on `globalThis`, so that nothing here depends on it:
 * what the request used since the last call, as CSS text.
 */
type StylerFlush = () => readonly [variables: string, rules: string]

const stylerFlush = (): StylerFlush | undefined =>
  (globalThis as { __PYREON_STYLER_FLUSH__?: StylerFlush }).__PYREON_STYLER_FLUSH__

/** Whether the styler is loaded: without it there are no styles to place. */
export const hasStyler = (): boolean => stylerFlush() !== undefined

const styleTag = (attrs: string, css: string): string =>
  css && `<style ${attrs}>${styleText(css)}</style>`

/** The tags with the styles the request used since the last call; `part` names the part of the page they came with. */
export function takeStreamStyles(part: string | number, nonceAttr: string): string {
  const [variables, rules] = stylerFlush()?.() ?? ['', '']
  const attrs = `${STREAMED}="${part}"${nonceAttr}`

  return styleTag(`${VARIABLES} ${attrs}`, variables) + styleTag(attrs, rules)
}

/**
 * What a streamed page has in the head slot, where a string page has its styles:
 * the ones the render used so far, then the styler's tag. That one is empty: it
 * keeps the place for the styles that come later, which go in front of it, and
 * for the rules of the client, which come after all of them. Nothing when the
 * styler is not loaded.
 */
export function _streamHeadStyles(nonceAttr: string): string {
  if (!hasStyler()) return ''

  return `${takeStreamStyles('shell', nonceAttr)}<style ${RULES}${nonceAttr}></style>`
}

/**
 * The part of the swap helper that moves the streamed styles (`d` is the
 * document there). New variables take the place of the ones the head has, in the same
 * element, because the client may hold it already.
 */
export const MOVE_STYLES =
  'var h=d.head;' +
  `d.querySelectorAll("body style[${STREAMED}]").forEach(function(n){` +
  `var v=n.matches("[${VARIABLES}]")&&h.querySelector("[${VARIABLES}]");` +
  'if(v){v.textContent=n.textContent;n.remove()}' +
  `else h.insertBefore(n,h.querySelector((v===null?"style[${STREAMED}],":"")+"style[${RULES}]"))});`
