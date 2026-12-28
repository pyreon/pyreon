import type { ComponentFn, VNode } from '@pyreon/core'
import { h, pushContext } from '@pyreon/core'
import { _notCounted, _placeCount } from '@pyreon/core/internal'
import { renderToString } from '@pyreon/runtime-server'
import { _renderPosition } from '@pyreon/runtime-server/internal'
import { HeadContext } from './context'
import { serializeHead } from './serialize'
import { orderedHeadContext } from './stream'

export type { DocumentTagSite, PreparedDocumentAttrs } from './serialize'
export { applyDocumentAttrs, prepareDocumentAttrs, serializeHead } from './serialize'
// Server plumbing for `@pyreon/server`'s template slots (no manifest entry).
export { type DocumentTag, scanDocumentTags } from './serialize'
// Server plumbing for `@pyreon/server`'s stream mode (#5011); not documented
// API while the streaming design settles (no manifest entry).
export {
  createStreamHead,
  type StreamHead,
  type StreamHeadOptions,
  type StreamPosition,
  type WriteDocumentAttrs,
} from './stream'

/**
 * Render a Pyreon app to an HTML fragment + a serialized <head> string.
 *
 * The returned `head` string can be injected directly into your HTML template:
 *
 * @example
 * const { html, head } = await renderWithHead(h(App, null))
 * const page = `<!DOCTYPE html>
 * <html>
 *   <head>
 *     <meta charset="UTF-8" />
 *     ${head}
 *   </head>
 *   <body><div id="app">${html}</div></body>
 * </html>`
 */
export interface RenderWithHeadResult {
  html: string
  head: string
  /** Attributes to set on the <html> element */
  htmlAttrs: Record<string, string>
  /** Attributes to set on the <body> element */
  bodyAttrs: Record<string, string>
}

export interface RenderWithHeadOptions {
  /**
   * CSP nonce for the current request. Stamped onto every inline `<script>` /
   * `<style>` tag head emits, so a strict `script-src`/`style-src 'nonce-…'`
   * policy admits them. Pass the per-request value (`useRequestLocals().cspNonce`);
   * omit for SSG / no-CSP (no attribute is added). A user-supplied `nonce` on a
   * specific tag wins — this only fills tags that don't already carry one.
   */
  nonce?: string | undefined
}

export async function renderWithHead(
  app: VNode,
  options?: RenderWithHeadOptions,
): Promise<RenderWithHeadResult> {
  // Ranked by render position like a streamed head, so what a subtree that
  // left the document registered does not count: the children an
  // `<ErrorBoundary>` replaced with its fallback during the render.
  const { ctx } = orderedHeadContext(_renderPosition)

  // HeadInjector runs inside renderToString's ALS scope, so pushContext reaches
  // the per-request context stack rather than the module-level fallback stack.
  function HeadInjector(): VNode {
    pushContext(new Map([[HeadContext.id, ctx]]))
    return app
  }

  // The browser has no such component.
  // door: `HeadInjector` of this file
  const html = await renderToString(h(_placeCount(HeadInjector as ComponentFn, _notCounted), null))
  const titleTemplate = ctx.resolveTitleTemplate()
  const head = serializeHead(ctx.resolve(), titleTemplate, options?.nonce)
  return {
    html,
    head,
    htmlAttrs: ctx.resolveHtmlAttrs(),
    bodyAttrs: ctx.resolveBodyAttrs(),
  }
}
