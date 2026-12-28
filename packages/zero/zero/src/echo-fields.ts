// Which posted values may stay in a page that is rendered again after a failed
// post. Decided from the finished HTML, so it does not matter how a field was
// written (a template, a spread, `h()`), in which order its attributes stand,
// or in which language it is named.
import { withoutHtmlEscapes } from './action-secrets'

type Posted = Readonly<Record<string, string>>

/** Reads the page's HTML as it streams by. */
export interface EchoFields {
  /** The next piece of the page, without a posted value in a field for a secret. */
  write(html: string): string
  /** What was held back: call it once, after the last piece. */
  end(): string
  /** A field with this name was written, and none of them takes a secret. */
  isShown(name: string): boolean
  /** A field with this name was written, and one of them takes a secret. */
  isSecret(name: string): boolean
}

/** Elements whose content is text: a tag in there is not a tag. */
const TEXT_ELEMENTS = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes'])

/** The browser's own fields: only these get a posted value back when the page hydrates. */
const FIELDS = new Set(['input', 'textarea', 'select'])

/** `autocomplete` words for a secret: a password shown as text is still one. */
const SECRET_AUTOCOMPLETE = /(?:^|\s)(?:current-password|new-password|one-time-code|cc-number|cc-csc)(?:\s|$)/i

/** One attribute: its name, and its value in any of the three spellings. */
const ATTRIBUTE = /\s*([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g

/** The index of the end of the comment whose text goes on at `from`, or -1. A browser ends one at `--!>` too. */
function commentEnd(html: string, from: number): number {
  const end = /--!?>/g
  end.lastIndex = from

  return end.exec(html)?.index ?? -1
}

/** The index of the `>` that ends the tag starting at `from`, or -1 when it is not there yet. */
function tagEnd(html: string, from: number): number {
  for (let i = from; i < html.length; i++) {
    if (html[i] === '>') return i
    if (html[i] !== '=') continue
    while (/\s/.test(html[i + 1] ?? '')) i++
    const quote = html[i + 1]
    if (quote !== '"' && quote !== "'") continue
    i = html.indexOf(quote, i + 2)
    if (i === -1) return -1
  }

  return -1
}

/**
 * Follows a page and decides which posted values it may carry.
 *
 * `posted` answers the values the page has read so far. A posted value never
 * stays in an element for a secret (`type="password"`, or an `autocomplete`
 * that says so), and only a name written on another kind of field is
 * {@link EchoFields.isShown}: a name the page never wrote stays closed.
 * A value the app itself puts into a password field is not touched.
 */
export function followEchoFields(posted: () => Posted | undefined): EchoFields {
  const shown = new Set<string>()
  const secret = new Set<string>()
  let held = ''
  /** Inside a comment or a text element: what ends it, in lower case. */
  let until = ''

  function isPosted(name: string | undefined, value: string): boolean {
    const values = posted()
    if (values === undefined) return false

    return (name !== undefined && Object.hasOwn(values, name)) || (value !== '' && Object.values(values).includes(value))
  }

  /** The tag of a field, without its value when that is a posted secret. */
  function fieldTag(tag: string, element: string): string {
    const nameEnd = 1 + element.length
    const body = tag.slice(nameEnd, -1)
    const attributes = new Map<string, string>()
    for (const [, name, double, single, bare] of body.matchAll(ATTRIBUTE)) {
      const key = name!.toLowerCase()
      // The first one counts, as in a browser.
      if (!attributes.has(key)) attributes.set(key, withoutHtmlEscapes(double ?? single ?? bare ?? ''))
    }
    const name = attributes.get('name')
    const isSecret =
      (attributes.get('type')?.trim().toLowerCase() === 'password' || SECRET_AUTOCOMPLETE.test(attributes.get('autocomplete') ?? ''))
    if (name && isSecret) secret.add(name)
    else if (name && FIELDS.has(element)) shown.add(name)
    if (!isSecret || !isPosted(name, attributes.get('value') ?? '')) return tag

    return `${tag.slice(0, nameEnd)}${body.replace(ATTRIBUTE, (all, key: string) => (key.toLowerCase() === 'value' ? '' : all))}>`
  }

  function write(chunk: string): string {
    const html = held + chunk
    // Letter by letter: `toLowerCase()` makes `İ` longer, and the indexes must agree.
    const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())
    held = ''
    let out = ''
    let at = 0
    const hold = (from: number) => {
      held = html.slice(from)

      return out + html.slice(at, from)
    }

    while (at < html.length) {
      if (until !== '') {
        const end = until === '-->' ? commentEnd(html, at) : lower.indexOf(until, at)
        // The end may be cut by the edge of this piece (`--!>` is the longer end of a comment).
        if (end === -1) return hold(Math.max(at, html.length - until.length))
        out += html.slice(at, end)
        at = end
        until = ''
      }
      const open = html.indexOf('<', at)
      if (open === -1) return out + html.slice(at)
      if ('<!--'.startsWith(html.slice(open, open + 4))) {
        const next = html.slice(open + 4, open + 6)
        if (next === '' || next === '-') return hold(open)
        // `<!-->` and `<!--->` are whole comments.
        const isWhole = next[0] === '>' || next === '->'
        const from = open + 4 + (isWhole ? next.indexOf('>') + 1 : 0)
        out += html.slice(at, from)
        at = from
        if (!isWhole) until = '-->'
        continue
      }
      const element = /^[a-z][^\s/>]*/.exec(lower.slice(open + 1, open + 65))?.[0]
      if (element === undefined) {
        out += html.slice(at, open + 1)
        at = open + 1
        continue
      }
      const close = tagEnd(html, open + 1)
      if (close === -1) return hold(open)
      const tag = html.slice(open, close + 1)
      // A web component is a password field too (`<sl-input type="password">`).
      const isRead = FIELDS.has(element) || /password|autocomplete/.test(lower.slice(open, close))
      out += html.slice(at, open) + (isRead ? fieldTag(tag, element) : tag)
      at = close + 1
      if (TEXT_ELEMENTS.has(element) && !tag.endsWith('/>')) until = `</${element}`
    }

    return out
  }

  return {
    write,
    // A tag that never ends is not shown by a browser, and may hold a value.
    end: () => (until === '' && /^<[a-z]/i.test(held) ? '' : held),
    isShown: (name) => shown.has(name) && !secret.has(name),
    isSecret: (name) => secret.has(name),
  }
}
