const isBlank = (char: string | undefined): boolean => char === ' ' || char === '\t'

/**
 * `text` without the spaces and tabs around it: what a browser strips from a
 * cookie's name and value. `trim()` strips more (a no-break space, a vertical
 * tab), and to the browser those are part of the name.
 */
function stripBlanks(text: string): string {
  let start = 0
  let end = text.length
  while (isBlank(text[start])) start++
  while (end > start && isBlank(text[end - 1])) end--

  return text.slice(start, end)
}

/**
 * The cookies of a `Cookie` header as `[name, value]`, in the order the
 * browser sent them, with each name exactly as the browser has it. Nothing is
 * decoded. A part without `=` is not a cookie. When a name occurs twice, the
 * first one is the more specific one (longer path, then older): readers take it.
 */
export function cookiePairs(header: string | null | undefined): Array<[name: string, value: string]> {
  const pairs: Array<[string, string]> = []
  if (!header) return pairs
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq !== -1) pairs.push([stripBlanks(part.slice(0, eq)), stripBlanks(part.slice(eq + 1))])
  }

  return pairs
}
