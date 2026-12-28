import { type DocumentTag, scanDocumentTags } from '@pyreon/head/internal'

export const HEAD_SLOT = '<!--pyreon-head-->'
export const APP_SLOT = '<!--pyreon-app-->'
export const SCRIPTS_SLOT = '<!--pyreon-scripts-->'

/** The tags of a template that say where a missing placeholder goes, and the stylesheets of a page. */
interface Places {
  /** What is inside the element with `id="app"`, from its start tag to its own end tag. */
  app: { start: number; end: number } | null
  /** Index of the first `</head>`, else of `<body>`: a document may leave `<head>` out. */
  headEnd: number | null
  /** Index of the last `</body>`, else of the last `</html>`. */
  bodyEnd: number | null
}

const isApp = (tag: DocumentTag) => tag.attrs.some((attr) => attr.name.toLowerCase() === 'id' && attr.value === 'app')

export function placesOf(template: string): Places {
  const places: Places = { app: null, headEnd: null, bodyEnd: null }
  const ends = { body: null as number | null, html: null as number | null }
  // The app element: its name and start, and how many of its kind are open inside it.
  let open: { name: string; start: number; depth: number } | null = null
  scanDocumentTags(template, (tag) => {
    if (tag.closing && (tag.name === 'body' || tag.name === 'html')) ends[tag.name] = tag.start
    if (places.headEnd === null && tag.name === (tag.closing ? 'head' : 'body')) places.headEnd = tag.start
    if (open !== null && tag.name === open.name) {
      open.depth += tag.closing ? -1 : 1
      if (open.depth === 0) {
        places.app = { start: open.start, end: tag.start }
        open = null
      }
    } else if (open === null && places.app === null && !tag.closing && isApp(tag)) {
      open = { name: tag.name, start: tag.end, depth: 1 }
    }

    return false
  })
  places.bodyEnd = ends.body ?? ends.html

  return places
}

const missing = (slot: string, place: string, line: string) =>
  new Error(`[Pyreon] The HTML template (index.html in a zero app) has no ${slot}, and ${place}. Add the comment where it belongs:\n  ${line}`)

const insert = (text: string, at: number, slot: string) => text.slice(0, at) + slot + text.slice(at)

/**
 * `template` with its three placeholders, in the order head, app, scripts. This is
 * the one rule for the server (string and stream), the static build and dev, so
 * they all write the same document.
 *
 * A placeholder that is missing, or on the wrong side of the app, gets its place:
 * the app inside the element with `id="app"` (in place of what the template shows
 * there while the scripts load), the head in front of `</head>` (or of `<body>`),
 * the scripts in front of the last `</body>` (or `</html>`, or at the end).
 * A template with no place for the app or the head is an error: the page would
 * end up outside the document, or without its title.
 */
export function withTemplateSlots(template: string): string {
  const appAt = template.indexOf(APP_SLOT)
  const headAt = template.indexOf(HEAD_SLOT)
  const hasHead = headAt >= 0 && headAt < appAt
  const hasScripts = appAt >= 0 && template.indexOf(SCRIPTS_SLOT, appAt) >= 0
  if (hasHead && hasScripts) return template

  if (appAt < 0) {
    const { app } = placesOf(template)
    if (app === null) throw missing(APP_SLOT, 'no element with id="app" to put the page into', `<body><div id="app">${APP_SLOT}</div></body>`)

    return withTemplateSlots(template.slice(0, app.start) + APP_SLOT + template.slice(app.end))
  }

  // From the end to the start: what is inserted first does not move the other place.
  const { headEnd, bodyEnd } = placesOf(template)
  let out = template
  if (!hasScripts) out = insert(out, bodyEnd !== null && bodyEnd > appAt ? bodyEnd : out.length, SCRIPTS_SLOT)
  if (!hasHead) {
    if (headEnd === null || headEnd > appAt) throw missing(HEAD_SLOT, 'no </head> to put the title and the other head tags before', `<head>${HEAD_SLOT}</head>`)
    out = insert(out, headEnd, HEAD_SLOT)
  }

  return out
}
