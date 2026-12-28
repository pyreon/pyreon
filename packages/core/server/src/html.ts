/**
 * HTML template processing for SSR/SSG.
 *
 * Templates use comment placeholders:
 *   <!--pyreon-head-->     — replaced with <head> tags (title, meta, link, etc.)
 *   <!--pyreon-app-->      — replaced with rendered application HTML
 *   <!--pyreon-scripts-->  — replaced with client entry script + inline loader data
 *
 * A template without one of them gets it in its place (`template-slots.ts`).
 */
import { applyDocumentAttrs, type DocumentTagSite, prepareDocumentAttrs } from '@pyreon/head/ssr'
import { stringifyLoaderDataForScript } from '@pyreon/router'
import { APP_SLOT, HEAD_SLOT, placesOf, SCRIPTS_SLOT, withTemplateSlots } from './template-slots'

export const DEFAULT_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <!--pyreon-head-->
</head>
<body>
  <div id="app"><!--pyreon-app--></div>
  <!--pyreon-scripts-->
</body>
</html>`

export interface TemplateData {
  head: string
  app: string
  scripts: string
  /**
   * `useHead({ htmlAttrs })` (`renderWithHead().htmlAttrs`), written into the
   * template's `<html>` start tag: the head's value wins per attribute,
   * `class` is merged. Omitted or `{}` leaves the template as it is.
   */
  htmlAttrs?: Record<string, string> | undefined
  /** `useHead({ bodyAttrs })`, written into the template's `<body>` start tag. */
  bodyAttrs?: Record<string, string> | undefined
  /**
   * The links of the page's own stylesheets. They stand at the end of the
   * `<head>`, behind the stylesheet that the template links itself.
   */
  styles?: string | undefined
}

function hasAttrs(record: Record<string, string> | undefined): boolean {
  if (record === undefined) return false
  for (const _ in record) return true
  return false
}

/**
 * Pre-compiled template — splits the template string once so that
 * each request only concatenates 6 parts instead of scanning 3x with `.replace()`.
 */
export interface CompiledTemplate {
  /** [before-head, between-head-app, between-app-scripts, after-scripts] */
  parts: [string, string, string, string]
  /**
   * The template's `<html>` / `<body>` start tags and the end of its `<head>`,
   * located once by `compileTemplate` (part index + offsets inside that part),
   * so a request that sets `htmlAttrs` / `bodyAttrs` or has `styles` only
   * writes those places. Absent on a hand-built `CompiledTemplate` (the slower
   * whole-template path runs, and `styles` stand behind the head tags).
   */
  documentTags?: CompiledDocumentTags | undefined
}

/** What a page writes into its template besides the three placeholders. */
type PlacedData = Pick<TemplateData, 'htmlAttrs' | 'bodyAttrs' | 'styles'>

/** A place of a compiled template: the part holding it, its range there, and what a page puts in its place (`null`: it stays). */
interface CompiledPlace {
  name: 'html' | 'body' | 'styles'
  part: number
  start: number
  end: number
  render: (data: PlacedData) => string | null
}

interface CompiledDocumentTags {
  /** The located places, LAST first, so splicing one never moves the other's offsets. */
  sites: CompiledPlace[]
}

const PLACEHOLDERS = [HEAD_SLOT, APP_SLOT, SCRIPTS_SLOT]

export function compileTemplate(source: string): CompiledTemplate {
  const template = withTemplateSlots(source)
  const parts = splitTemplate(template)

  return { parts, documentTags: compileDocumentTags(template, parts) }
}

function splitTemplate(template: string): CompiledTemplate['parts'] {
  const [beforeHead, afterHead] = splitOnce(template, HEAD_SLOT)
  const [betweenHeadApp, afterApp] = splitOnce(afterHead, APP_SLOT)
  const [betweenAppScripts, afterScripts] = splitOnce(afterApp, SCRIPTS_SLOT)

  return [beforeHead, betweenHeadApp, betweenAppScripts, afterScripts]
}

/**
 * Locate the document tags in the WHOLE template (exactly what
 * `applyDocumentAttrs` reads) and the end of its head, and map each to the
 * part that holds it.
 */
function compileDocumentTags(template: string, parts: CompiledTemplate['parts']): CompiledDocumentTags {
  const doc = prepareDocumentAttrs(template)
  // Where each part starts in the template.
  const starts: number[] = []
  let at = 0
  for (let p = 0; p < parts.length; p++) {
    starts.push(at)
    at += (parts[p] as string).length + (p < PLACEHOLDERS.length ? (PLACEHOLDERS[p] as string).length : 0)
  }
  const sites: CompiledPlace[] = []
  const locate = (name: CompiledPlace['name'], start: number, end: number, render: CompiledPlace['render']): void => {
    for (let p = parts.length - 1; p >= 0; p--) {
      const s = starts[p] as number
      if (start < s) continue
      if (end > s + (parts[p] as string).length) {
        throw new Error(`[Pyreon] The HTML template has a placeholder inside its <${name}> tag: ${template.slice(start, end)}. Move the comment behind the tag; attributes come from useHead({ ${name}Attrs }).`)
      }
      sites.push({ name, part: p, start: start - s, end: end - s, render })

      return
    }
  }
  const tag = (name: 'html' | 'body', site: DocumentTagSite | null): void => {
    if (site !== null) locate(name, site.start, site.end, (data) => site.render(data[`${name}Attrs`]))
  }
  // A template without </head> and <body> has its head slot in the document's start: the styles go behind it.
  const headEnd = placesOf(template).headEnd ?? (starts[1] as number)
  // From the last to the first. The body tag comes before the head's end, which can be the same place.
  tag('body', doc.body)
  locate('styles', headEnd, headEnd, ({ styles }) => styles || null)
  tag('html', doc.html)
  sites.sort((x, y) => y.part - x.part || y.start - x.start)

  return { sites }
}

function splitOnce(str: string, delimiter: string): [string, string] {
  const idx = str.indexOf(delimiter)
  if (idx === -1) return [str, '']
  return [str.slice(0, idx), str.slice(idx + delimiter.length)]
}

/** One page in one step. A server that fills the same template many times compiles it once. */
export function processTemplate(template: string, data: TemplateData): string {
  return processCompiledTemplate(compileTemplate(template), data)
}

/** Fast path using a pre-compiled template */
export function processCompiledTemplate(compiled: CompiledTemplate, data: TemplateData): string {
  let [p0, p1, p2, p3] = compiled.parts
  if (hasAttrs(data.htmlAttrs) || hasAttrs(data.bodyAttrs) || data.styles) {
    const tags = compiled.documentTags
    if (tags === undefined) {
      // The document tags are located in the WHOLE template, as `compileTemplate`
      // does: rewriting the parts one by one could take a tag from the wrong
      // part, or write into two parts.
      const doc = applyDocumentAttrs(
        p0 + HEAD_SLOT + p1 + APP_SLOT + p2 + SCRIPTS_SLOT + p3,
        data.htmlAttrs,
        data.bodyAttrs,
      )

      ;[p0, p1, p2, p3] = splitTemplate(doc)

      return p0 + data.head + (data.styles ? `\n${data.styles}` : '') + p1 + data.app + p2 + data.scripts + p3
    }
    // The places were located once, in `compileTemplate`: only they are
    // rendered per request and spliced into their parts.
    ;[p0, p1, p2, p3] = splicePlaces(compiled.parts, tags.sites, data)
  }

  return p0 + data.head + p1 + data.app + p2 + data.scripts + p3
}

function splicePlaces(source: CompiledTemplate['parts'], sites: CompiledPlace[], data: PlacedData): CompiledTemplate['parts'] {
  const parts: CompiledTemplate['parts'] = [...source]
  for (const place of sites) {
    const rendered = place.render(data)
    if (rendered === null) continue
    const part = parts[place.part as 0]
    parts[place.part as 0] = part.slice(0, place.start) + rendered + part.slice(place.end)
  }

  return parts
}

/**
 * Stream mode (#5011): the two parts of the SHELL (before and after the head
 * slot) with `htmlAttrs` / `bodyAttrs` written into the `<html>` / `<body>`
 * start tags they hold and the page's `styles` at the end of its head, and
 * which of the two tags the shell carries. A tag
 * after the app slot, or of a hand-built `CompiledTemplate`, is not written: its attributes go out with the stream's head update script.
 */
export function shellDocumentAttrs(
  compiled: CompiledTemplate,
  data: PlacedData,
): { p0: string; p1: string; html: boolean; body: boolean } {
  const tags = compiled.documentTags
  const sites = tags === undefined ? [] : tags.sites.filter((t) => t.part < 2)
  const [p0, p1] = splicePlaces(compiled.parts, sites, data)

  return { p0, p1, html: sites.some((t) => t.name === 'html'), body: sites.some((t) => t.name === 'body') }
}

/**
 * Build the script tags for client hydration.
 *
 * Emits:
 *   1. Inline script with serialized loader data (if any)
 *   2. Module script tag pointing to the client entry
 */
export function buildScripts(
  clientEntry: string,
  loaderData: Record<string, unknown> | null,
): string {
  const parts: string[] = []

  if (loaderData && Object.keys(loaderData).length > 0) {
    // M2.2 — safe serializer: strips function/symbol values silently,
    // throws a Pyreon-prefixed error on circular refs naming the offending
    // key, and escapes </script> for safe inline embedding.
    const json = stringifyLoaderDataForScript(loaderData)
    parts.push(`<script>window.__PYREON_LOADER_DATA__=${json}</script>`)
  }

  parts.push(`<script type="module" src="${clientEntry}"></script>`)

  return parts.join('\n  ')
}

/** Pre-build the static client entry script tag (invariant across requests) */
export function buildClientEntryTag(clientEntry: string): string {
  return `<script type="module" src="${clientEntry}"></script>`
}

/** Fast path: build scripts with a pre-built client entry tag */
export function buildScriptsFast(
  clientEntryTag: string,
  loaderData: Record<string, unknown> | null,
  nonce?: string,
): string {
  if (loaderData && Object.keys(loaderData).length > 0) {
    // M2.2 — safe serializer (same contract as `buildScripts`).
    const json = stringifyLoaderDataForScript(loaderData)
    // Same nonce the string-mode pipeline puts on this script — without it a
    // strict `script-src 'nonce-…'` policy blocked loader data on streamed pages.
    const safeNonce = nonce ? nonce.replace(/["'<>\s]/g, '') : ''
    const nonceAttr = safeNonce ? ` nonce="${safeNonce}"` : ''

    return `<script${nonceAttr}>window.__PYREON_LOADER_DATA__=${json}</script>\n  ${clientEntryTag}`
  }

  return clientEntryTag
}
