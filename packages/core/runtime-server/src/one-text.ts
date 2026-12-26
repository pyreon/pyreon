/**
 * Rendered children as the one text a `<title>` or a `<textarea>` holds (`NS_TEXT`).
 * The browser shows a comment in there as text, and nothing needs the renderer's: the
 * range of an accessor, the marks of an async component. No `<` is left, so what a
 * comment stood in stays text too.
 *
 * In one pass: the search for an end stops for good at the first comment without one,
 * so the time follows the length of the text, however many comments it opens.
 */
export function oneText(html: string): string {
  let kept = ''
  let from = 0
  for (;;) {
    const start = html.indexOf('<!--', from)
    const end = start === -1 ? -1 : html.indexOf('-->', start + 4)
    if (end === -1) return (kept + html.slice(from)).replace(/</g, '&lt;')
    kept += html.slice(from, start)
    from = end + 3
  }
}
