import type { ComponentFn, VNode } from '@pyreon/core'
import { h, pushContext } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { createHeadContext, HeadContext, type HeadContextValue } from './context'
import { serializeHead } from './serialize'
import type { CollectedHead } from './stream'

export { serializeHead } from './serialize'
export { type CollectedHead, headUpdateScript } from './stream'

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
  const collector = createHeadCollector(options)
  const html = await renderToString(collector.wrap(app))

  return { html, ...collector.render() }
}

/** What {@link createHeadCollector} returns. */
export interface HeadCollector {
  /**
   * The head context every `useHead()` registers with. Either render
   * `wrap(app)`, or `provide(HeadContext, collector.context)` at request scope
   * (inside `runWithRequestContext`, before the render starts).
   */
  context: HeadContextValue
  /** `app`, wrapped in a component that provides {@link HeadCollector.context}. */
  wrap(app: VNode): VNode
  /** The head registered so far, serialized (the same fields `renderWithHead` returns). */
  render(): CollectedHead
  /**
   * Bumped on every `useHead()` registration or removal. Compare two reads to
   * know whether the head changed in between (stream mode: whether a resolved
   * Suspense boundary registered head that the sent shell does not have).
   */
  version(): number
}

/**
 * Collect `useHead()` from a render you drive yourself — `renderToStream`, or
 * any pipeline that is not `renderToString`. Render `collector.wrap(app)` (or
 * provide `collector.context` at request scope), then read `collector.render()`
 * whenever you need the head: for a stream, in `renderToStream`'s
 * `shellPrefix`, and again after a late boundary, through
 * {@link headUpdateScript}. `renderWithHead` is this plus `renderToString`.
 *
 * @example
 * const collector = createHeadCollector({ nonce })
 * const stream = renderToStream(collector.wrap(h(App, null)), {
 *   shellPrefix: () => template.replace('<!--pyreon-head-->', () => collector.render().head),
 * })
 */
export function createHeadCollector(options?: RenderWithHeadOptions): HeadCollector {
  const ctx: HeadContextValue = createHeadContext()
  let version = 0
  const add = ctx.add.bind(ctx)
  const remove = ctx.remove.bind(ctx)
  ctx.add = (id, entry) => {
    version++
    add(id, entry)
  }
  ctx.remove = (id) => {
    version++
    remove(id)
  }

  return {
    context: ctx,
    wrap(app) {
      // HeadInjector runs inside the renderer's ALS scope, so pushContext reaches
      // the per-request context stack rather than the module-level fallback stack.
      function HeadInjector(): VNode {
        pushContext(new Map([[HeadContext.id, ctx]]))
        return app
      }

      return h(HeadInjector as ComponentFn, null)
    },
    render: () => ({
      head: serializeHead(ctx.resolve(), ctx.resolveTitleTemplate(), options?.nonce),
      htmlAttrs: ctx.resolveHtmlAttrs(),
      bodyAttrs: ctx.resolveBodyAttrs(),
    }),
    version: () => version,
  }
}
