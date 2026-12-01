/**
 * HTML template processing for SSR/SSG.
 *
 * Templates use comment placeholders:
 *   <!--pyreon-head-->     — replaced with <head> tags (title, meta, link, etc.)
 *   <!--pyreon-app-->      — replaced with rendered application HTML
 *   <!--pyreon-scripts-->  — replaced with client entry script + inline loader data
 */
import { applyDocumentAttrs } from '@pyreon/head/ssr'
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
}

export function compileTemplate(template: string): CompiledTemplate {
  if (!template.includes('<!--pyreon-app-->')) {
    throw new Error('[Pyreon] Template must contain <!--pyreon-app--> placeholder')
  }
  const [beforeHead, afterHead] = splitOnce(template, '<!--pyreon-head-->')
  const [betweenHeadApp, afterApp] = splitOnce(afterHead, '<!--pyreon-app-->')
  const [betweenAppScripts, afterScripts] = splitOnce(afterApp, '<!--pyreon-scripts-->')

  return { parts: [beforeHead, betweenHeadApp, betweenAppScripts, afterScripts] }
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
  const [p0, p1, p2, p3] = compiled.parts
  if (hasAttrs(data.htmlAttrs) || hasAttrs(data.bodyAttrs)) {
    // The document attributes are located in the WHOLE template, once, exactly
    // as `processTemplate` does: rewriting the parts one by one could take a
    // tag from the wrong part, or write into two parts. Only pages that set
    // `htmlAttrs` / `bodyAttrs` pay for the re-join.
    const doc = applyDocumentAttrs(
      `${p0}<!--pyreon-head-->${p1}<!--pyreon-app-->${p2}<!--pyreon-scripts-->${p3}`,
      data.htmlAttrs,
      data.bodyAttrs,
    )

    return processCompiledTemplate(compileTemplate(doc), { head: data.head, app: data.app, scripts: data.scripts })
  }

  return p0 + data.head + p1 + data.app + p2 + data.scripts + p3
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
