import { CLOSED_ELEMENTS, isForeign, NS_HTML, nsCode, stepNs } from './namespace'

/** The rest of a tag behind its name, up to the `>` that ends it: one in a quoted attribute value does not. */
const REST = `(?:[^>=]|=(?!\\s*["'])|=\\s*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)))*>?`

/** What the parser reads as one: a comment (`</` and a sign starts one too), a tag. */
const PIECES = new RegExp(
  ['<!--(?:-?>|[^]*?(?:--!?>|$))', '<(?:!(?!--)|/(?![a-z>])|\\?)[^>]*>?', `<(/?)([a-z][^\\s/>]*)${REST}`].join('|'),
  'gi',
)

/** An open element that matters for what follows: its name, and the namespace around it. */
type Open = readonly [name: string, around: number]

/**
 * The place in `open` of the element that an end tag closes, or -1. Only its own end tag
 * leaves a `<template>` of HTML. Browsers nest no deeper than 512 elements, so nothing
 * further out is looked at.
 */
function closedBy(name: string, open: readonly Open[]): number {
  for (let i = open.length - 1; i >= 0 && i >= open.length - 512; i--) {
    const [opened, around] = open[i]!
    if (opened === name) return i
    if (opened === 'template' && !isForeign(around)) return -1
  }

  return -1
}

/**
 * `html` as the content of a `<template>`, where late content waits for its place.
 * Raw HTML can hold an end tag `</template>` that closes nothing. In a page the
 * parser passes over it, here it would end the content, so it gets the name of an
 * element that does not exist. A `<template>` that raw HTML leaves open is closed.
 *
 * Which tags the parser reads depends on where they stand: in a `<style>` of HTML there
 * are none, in one of an `<svg>` all of them count. So the scan follows the namespace.
 */
export function templateContent(html: string): string {
  if (!/<\/?template/i.test(html)) return html
  const open: Open[] = []
  let ns = NS_HTML
  let content = ''
  let from = 0
  PIECES.lastIndex = 0
  for (let piece = PIECES.exec(html); piece !== null; piece = PIECES.exec(html)) {
    const name = piece[2]?.toLowerCase()
    if (name === undefined) continue
    const code = nsCode(name)
    if (piece[1] === '/') {
      const i = closedBy(name, open)
      if (i >= 0) {
        ns = open[i]![1]
        open.length = i
      } else if (name === 'template') {
        content += `${html.slice(from, piece.index)}</template-`
        from = piece.index + 10
      }
    } else if (name === 'template') {
      open.push([name, ns])
    } else if (!isForeign(ns) && CLOSED_ELEMENTS.has(name)) {
      // A text, up to the end tag.
      const end = html.slice(PIECES.lastIndex).search(new RegExp(`</${name}[\\s/>]`, 'i'))
      if (end < 0) break
      open.push([name, ns])
      PIECES.lastIndex += end
    } else if (code !== undefined && !piece[0].endsWith('/>')) {
      open.push([name, ns])
      ns = stepNs(code, ns)
    }
  }

  return content + html.slice(from) + '</template>'.repeat(open.filter(([name]) => name === 'template').length)
}
