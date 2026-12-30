import type { Element, ElementContent, Nodes as HastNodes, Root as HastRoot } from 'hast'
import { toHtml } from 'hast-util-to-html'
import type { Root } from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'
import { defaultHandlers, type Handler, type State, toHast } from 'mdast-util-to-hast'
import { parseFrontmatter } from '../pipeline/frontmatter'
import { grammar, normalizeDirectiveFences } from '../pipeline/grammar'
import { extractDirectiveSource } from '../pipeline/remark-plugins/math-mermaid-details'

// ─── Markdown → standalone HTML for feed bodies ───────────────────────────
//
// An RSS `<content:encoded>` body is read outside the site: by a feed
// reader, or by an importer such as dev.to's "Publishing from RSS". It gets
// none of the site's components, CSS or router, so this renders the plain
// CommonMark + GFM document — headings, lists, tables, code blocks (without
// syntax colouring), links and images — and makes every URL absolute.
//
// Site-only constructs degrade to their content: a `:::tip` container or a
// component becomes what is written inside it, a formula or a diagram its
// source. The text is read as the page reads it (`grammar`), so what is no text
// there (an import, a comment in braces) is none here.

let _processor: ReturnType<typeof grammar> | null = null

const text = (value: string): ElementContent => ({ type: 'text', value })

const element = (tagName: string, children: ElementContent[], properties: Element['properties'] = {}): Element => ({
  type: 'element',
  tagName,
  properties,
  children,
})

/** `test:e2e` or `10:30` in a sentence is read as a directive named `e2e` or `30`: write it as it stands. */
const asWritten = (state: State, node: { type: string; name: string; children: [] }): ElementContent[] => {
  const label = state.all(node as never)

  return [
    text(`${node.type === 'leafDirective' ? '::' : ':'}${node.name}`),
    ...(label.length > 0 ? [text('['), ...label, text(']')] : []),
  ]
}

/** What is inside a component or a tag, without it. A line break stays one. */
const inside: Handler = (state, node: { name: string | null }) => {
  if (node.name === 'script' || node.name === 'style') return undefined

  return node.name === 'br' ? element('br', []) : state.all(node as never)
}

/** `{'<'}` is how a page writes a character that starts a tag. Any other expression needs the page. */
const literal: Handler = (_state, node: { data?: { estree?: { body: Array<{ expression?: { value?: unknown } }> } } }) => {
  const value = node.data?.estree?.body[0]?.expression?.value

  return typeof value === 'string' || typeof value === 'number' ? text(String(value)) : undefined
}

const handlersFor = (source: string): Record<string, Handler> => ({
  // Without the component that stood alone in it, a paragraph is empty.
  paragraph: (state, node) => {
    const p = defaultHandlers.paragraph(state, node)

    return p.children.length > 0 ? p : undefined
  },
  textDirective: asWritten,
  leafDirective: (state, node) => element('p', asWritten(state, node)),
  containerDirective: (state, node: ContainerDirective) => {
    const isSource = node.name === 'math' || node.name === 'mermaid'
    const code = isSource ? extractDirectiveSource(node, source) : null

    return code === null
      ? element('div', state.all(node))
      : element('pre', [element('code', [text(code)], { className: [`language-${node.name}`] })])
  },
  mdxJsxFlowElement: inside,
  mdxJsxTextElement: inside,
  mdxFlowExpression: literal,
  mdxTextExpression: literal,
  mdxjsEsm: () => undefined,
})

/** Resolve a link or image URL against the page it appears on. Anchors stay
 *  page-relative to the item; `mailto:` and other schemes pass through. */
function absolutize(url: string, pageUrl: string): string {
  if (url.length === 0) return url
  try {
    return new URL(url, pageUrl).href
  } catch {
    return url
  }
}

function rewriteUrls(node: HastNodes, pageUrl: string): void {
  if (node.type === 'element') {
    const el = node as Element
    for (const attr of ['href', 'src'] as const) {
      const value = el.properties[attr]
      if (typeof value === 'string') el.properties[attr] = absolutize(value, pageUrl)
    }
  }
  if ('children' in node) {
    for (const child of node.children) rewriteUrls(child as HastNodes, pageUrl)
  }
}

/**
 * Render a markdown source (frontmatter allowed) to an HTML fragment for a
 * feed item body. `pageUrl` is the item's absolute URL; relative and
 * root-relative links and images are resolved against it.
 *
 * @internal exported for the SEO emitter + tests
 */
export function markdownToFeedHtml(source: string, pageUrl: string): string {
  _processor ??= grammar(true)
  const body = normalizeDirectiveFences(parseFrontmatter(source).content)
  const mdast = _processor.runSync(_processor.parse(body)) as Root
  const hast = toHast(mdast, { handlers: handlersFor(body) }) as HastRoot
  rewriteUrls(hast, pageUrl)

  return toHtml(hast)
}
