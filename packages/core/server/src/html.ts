/**
 * HTML template processing for SSR/SSG.
 *
 * Templates use comment placeholders:
 *   <!--pyreon-head-->     — replaced with <head> tags (title, meta, link, etc.)
 *   <!--pyreon-app-->      — replaced with rendered application HTML
 *   <!--pyreon-scripts-->  — replaced with client entry script + inline loader data
 */
import { applyDocumentAttrs, type DocumentTagSite, prepareDocumentAttrs } from '@pyreon/head/ssr'
import { stringifyLoaderDataForScript } from '@pyreon/router'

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
   * The template's `<html>` / `<body>` start tags, located once by
   * `compileTemplate` (part index + offsets inside that part), so a request
   * that sets `htmlAttrs` / `bodyAttrs` only re-renders those two tags. Absent
   * on a hand-built `CompiledTemplate` (the slower whole-template path runs).
   */
  documentTags?: CompiledDocumentTags | undefined
}

/** One start tag of a compiled template: the part holding it and its range there. */
interface CompiledTagSite {
  name: 'html' | 'body'
  part: number
  start: number
  end: number
  site: DocumentTagSite
}

interface CompiledDocumentTags {
  /** The located tags, LAST first, so splicing one never moves the other's offsets. */
  sites: CompiledTagSite[]
  /**
   * A tag spans a placeholder (`<html <!--pyreon-head-->>`), or the parts do
   * not re-join to the template (a placeholder is missing): use the
   * whole-template path.
   */
  unsplittable: boolean
}

const PLACEHOLDERS = ['<!--pyreon-head-->', '<!--pyreon-app-->', '<!--pyreon-scripts-->']

export function compileTemplate(template: string): CompiledTemplate {
  if (!template.includes('<!--pyreon-app-->')) {
    throw new Error('[Pyreon] Template must contain <!--pyreon-app--> placeholder')
  }
  const parts = splitTemplate(template)

  return { parts, documentTags: compileDocumentTags(template, parts) }
}

function splitTemplate(template: string): CompiledTemplate['parts'] {
  const [beforeHead, afterHead] = splitOnce(template, '<!--pyreon-head-->')
  const [betweenHeadApp, afterApp] = splitOnce(afterHead, '<!--pyreon-app-->')
  const [betweenAppScripts, afterScripts] = splitOnce(afterApp, '<!--pyreon-scripts-->')

  return [beforeHead, betweenHeadApp, betweenAppScripts, afterScripts]
}

/**
 * Locate the document tags in the WHOLE template (exactly what
 * `applyDocumentAttrs` reads) and map each to the part that holds it.
 */
function compileDocumentTags(template: string, parts: CompiledTemplate['parts']): CompiledDocumentTags {
  const [p0, p1, p2, p3] = parts
  if (`${p0}${PLACEHOLDERS[0]}${p1}${PLACEHOLDERS[1]}${p2}${PLACEHOLDERS[2]}${p3}` !== template) {
    return { sites: [], unsplittable: true }
  }
  const doc = prepareDocumentAttrs(template)
  // Where each part starts in the template.
  const starts: number[] = []
  let at = 0
  for (let p = 0; p < parts.length; p++) {
    starts.push(at)
    at += (parts[p] as string).length + (p < PLACEHOLDERS.length ? (PLACEHOLDERS[p] as string).length : 0)
  }
  let unsplittable = false
  const sites: CompiledTagSite[] = []
  const locate = (name: 'html' | 'body', site: DocumentTagSite | null): void => {
    if (site === null) return
    for (let p = parts.length - 1; p >= 0; p--) {
      const s = starts[p] as number
      if (site.start < s) continue
      if (site.end > s + (parts[p] as string).length) unsplittable = true
      sites.push({ name, part: p, start: site.start - s, end: site.end - s, site })
      return
    }
  }
  locate('html', doc.html)
  locate('body', doc.body)
  sites.sort((x, y) => y.site.start - x.site.start)

  return { sites, unsplittable }
}

function splitOnce(str: string, delimiter: string): [string, string] {
  const idx = str.indexOf(delimiter)
  if (idx === -1) return [str, '']
  return [str.slice(0, idx), str.slice(idx + delimiter.length)]
}

export function processTemplate(template: string, data: TemplateData): string {
  // Use FUNCTION replacements, not string replacements. With a string
  // replacement, `String.prototype.replace` still interprets `$$`, `$&`,
  // `` $` ``, `$'`, `$n` in the *replacement* even though the search is a
  // literal string. `data.app` is rendered SSR HTML and routinely
  // contains literal `$&` / `$$` (prices, code samples, math) — string
  // replacement would corrupt them. A replacer function returns its
  // value verbatim with zero `$`-pattern interpretation. Same
  // first-occurrence semantics as before.
  // The document attributes go into the TEMPLATE first, so rendered head or
  // app markup can never be mistaken for the document's own tags.
  const doc
    = hasAttrs(data.htmlAttrs) || hasAttrs(data.bodyAttrs)
      ? applyDocumentAttrs(template, data.htmlAttrs, data.bodyAttrs)
      : template

  return doc
    .replace('<!--pyreon-head-->', () => data.head)
    .replace('<!--pyreon-app-->', () => data.app)
    .replace('<!--pyreon-scripts-->', () => data.scripts)
}

/** Fast path using a pre-compiled template */
export function processCompiledTemplate(compiled: CompiledTemplate, data: TemplateData): string {
  let [p0, p1, p2, p3] = compiled.parts
  if (hasAttrs(data.htmlAttrs) || hasAttrs(data.bodyAttrs)) {
    const tags = compiled.documentTags
    if (tags === undefined || tags.unsplittable) {
      // The document attributes are located in the WHOLE template, exactly as
      // `processTemplate` does: rewriting the parts one by one could take a
      // tag from the wrong part, or write into two parts.
      const doc = applyDocumentAttrs(
        `${p0}<!--pyreon-head-->${p1}<!--pyreon-app-->${p2}<!--pyreon-scripts-->${p3}`,
        data.htmlAttrs,
        data.bodyAttrs,
      )

      ;[p0, p1, p2, p3] = splitTemplate(doc)

      return p0 + data.head + p1 + data.app + p2 + data.scripts + p3
    }
    // The tags were located once, in `compileTemplate`: only the two start
    // tags are rendered per request and spliced into their parts.
    ;[p0, p1, p2, p3] = spliceDocumentTags(compiled.parts, tags.sites, data.htmlAttrs, data.bodyAttrs)
  }

  return p0 + data.head + p1 + data.app + p2 + data.scripts + p3
}

function spliceDocumentTags(
  source: CompiledTemplate['parts'],
  sites: CompiledTagSite[],
  htmlAttrs: Record<string, unknown> | undefined,
  bodyAttrs: Record<string, unknown> | undefined,
): CompiledTemplate['parts'] {
  const parts: CompiledTemplate['parts'] = [...source]
  for (const tag of sites) {
    const rendered = tag.site.render(tag.name === 'html' ? htmlAttrs : bodyAttrs)
    if (rendered === null) continue
    const part = parts[tag.part as 0]
    parts[tag.part as 0] = part.slice(0, tag.start) + rendered + part.slice(tag.end)
  }

  return parts
}

/**
 * Stream mode (#5011): the two parts of the SHELL (before and after the head
 * slot) with `htmlAttrs` / `bodyAttrs` written into the `<html>` / `<body>`
 * start tags they hold, and which of the two tags the shell carries. A tag
 * after the app slot, or a template whose tags could not be located per part,
 * is not written: its attributes go out with the stream's head update script.
 */
export function shellDocumentAttrs(
  compiled: CompiledTemplate,
  htmlAttrs: Record<string, unknown>,
  bodyAttrs: Record<string, unknown>,
): { p0: string; p1: string; html: boolean; body: boolean } {
  const tags = compiled.documentTags
  const sites = tags === undefined || tags.unsplittable ? [] : tags.sites.filter((t) => t.part < 2)
  const [p0, p1] = spliceDocumentTags(compiled.parts, sites, htmlAttrs, bodyAttrs)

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
