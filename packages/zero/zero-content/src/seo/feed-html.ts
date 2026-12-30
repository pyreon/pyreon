import type { Element, ElementContent, Nodes as HastNodes, Root as HastRoot } from 'hast'
import { toHtml } from 'hast-util-to-html'
import type { Parents, Root } from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'
import type { MdxJsxAttributeValueExpression, MdxJsxFlowElement, MdxJsxTextElement } from 'mdast-util-mdx-jsx'
import { defaultHandlers, type Handler, type State, toHast } from 'mdast-util-to-hast'
import { calloutTitle } from '../_shared/callout-title'
import { parseFrontmatter } from '../pipeline/frontmatter'
import { grammar, normalizeDirectiveFences } from '../pipeline/grammar'
import { calloutOf } from '../pipeline/remark-plugins/callout'
import { extractDirectiveSource } from '../pipeline/remark-plugins/math-mermaid-details'

// ─── Markdown → standalone HTML for feed bodies ───────────────────────────
//
// An RSS `<content:encoded>` body is read outside the site: by a feed
// reader, or by an importer such as dev.to's "Publishing from RSS". It gets
// none of the site's components, CSS or router, so this renders the plain
// CommonMark + GFM document — headings, lists, tables, code blocks (without
// syntax colouring), links and images — and makes every URL absolute.
//
// Site-only constructs degrade to their content: a component becomes what is
// written inside it, a callout its title and its text, a formula or a diagram
// its source. An HTML tag stays when it says what the text is (a list, a table,
// a link), and without the attributes that need the site. The text is read as
// the page reads it (`grammar`), so what is no text there (an import, a comment
// in braces) is none here.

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

const names = (list: string): Set<string> => new Set(list.split(' '))

/** Tags that start on a line of their own: the words before and after one never touch. */
const BLOCKS = names(
  'address article aside blockquote caption col colgroup dd details div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody td tfoot th thead tr ul',
)

const INLINE = names(
  'a abbr b bdi bdo br cite code del dfn em i img ins kbd mark q rp rt ruby s samp small span strong sub sup time u var wbr',
)

const ATTRIBUTES = names('alt cite colspan datetime dir height href lang open reversed rowspan src start title width')

type Jsx = MdxJsxFlowElement | MdxJsxTextElement

/** The value of `{'<'}` or `{2}`. Any other expression needs the page. */
const literalOf = (node: MdxJsxAttributeValueExpression): string | number | undefined => {
  const statement = node.data?.estree?.body[0]
  if (statement?.type !== 'ExpressionStatement' || statement.expression.type !== 'Literal') return undefined
  const { value } = statement.expression

  return typeof value === 'string' || typeof value === 'number' ? value : undefined
}

const propertiesOf = (node: Jsx): Element['properties'] => {
  const properties: Element['properties'] = {}
  for (const attribute of node.attributes) {
    if (attribute.type !== 'mdxJsxAttribute' || !ATTRIBUTES.has(attribute.name)) continue
    const { value } = attribute
    properties[attribute.name] = value === null || value === undefined || typeof value === 'string' ? (value ?? true) : literalOf(value)
  }

  return properties
}

const isBlock = (node: ElementContent): boolean => node.type === 'element' && BLOCKS.has(node.tagName)

/** Blocks with nothing between them need no box around them; words do, or they would touch the words outside. */
const boxed = (children: ElementContent[]): Element | ElementContent[] => {
  const isSpace = (child: ElementContent) => child.type === 'text' && child.value.trim() === ''

  return children.every((child) => isBlock(child) || isSpace(child)) ? children.filter(isBlock) : element('div', children)
}

const isKept = (name: string | null): name is string => name !== null && (BLOCKS.has(name) || INLINE.has(name))

/** A tag that a reader of feeds knows, or what is inside a component or any other tag. */
const jsx = (state: State, node: Jsx, parent: Parents | undefined): Element | ElementContent[] | undefined => {
  if (node.name === 'script' || node.name === 'style') return undefined
  const children = state.all(node as never) as ElementContent[]
  if (isKept(node.name)) return element(node.name, children, propertiesOf(node))
  if (node.type === 'mdxJsxFlowElement') return boxed(children)
  // Two badges side by side are two words on the page, and only their boxes say so.
  const next = parent?.children[parent.children.indexOf(node as never) + 1]

  return next?.type === 'mdxJsxTextElement' && !isKept(next.name) ? [...children, text(' ')] : children
}

/** `{'<'}` is how a page writes a character that starts a tag. */
const literal: Handler = (_state, node: MdxJsxAttributeValueExpression) => {
  const value = literalOf(node)

  return value === undefined ? undefined : text(String(value))
}

/** A line of tags is read as a paragraph with the tags in it. A block in a paragraph would end it. */
const paragraph: Handler = (state, node) => {
  const p = defaultHandlers.paragraph(state, node)

  return p.children.some(isBlock) || p.children.length === 0 ? boxed(p.children) : p
}

const container = (state: State, node: ContainerDirective, source: string): Element => {
  if (node.name === 'math' || node.name === 'mermaid') {
    const code = extractDirectiveSource(node, source)
    if (code !== null) return element('pre', [element('code', [text(code)], { className: [`language-${node.name}`] })])
  }
  const callout = calloutOf(node)
  if (!callout) return element('div', state.all(node))
  const title = calloutTitle(callout.type, callout.title || undefined).map((part) =>
    part.code ? element('code', [text(part.text)]) : text(part.text),
  )

  return element('div', [element('p', [element('strong', title)]), ...state.all(node)])
}

const handlersFor = (source: string): Record<string, Handler> => ({
  paragraph,
  textDirective: asWritten,
  leafDirective: (state, node) => element('p', asWritten(state, node)),
  containerDirective: (state, node: ContainerDirective) => container(state, node, source),
  mdxJsxFlowElement: jsx,
  mdxJsxTextElement: jsx,
  mdxFlowExpression: literal,
  mdxTextExpression: literal,
  mdxjsEsm: () => undefined,
})

const SCHEMES = /^(?:https?|mailto|tel):$/

/**
 * An address in a feed: `http(s)`, `mailto` or `tel`, or one of the site, which gets the address of the page before it.
 * Any other one is left out, and the text of the link stays.
 */
function absolutize(url: string, pageUrl: string): string | undefined {
  try {
    const address = new URL(url, pageUrl)

    return SCHEMES.test(address.protocol) ? address.href : undefined
  } catch {
    return undefined
  }
}

function rewriteUrls(node: HastNodes, pageUrl: string): void {
  if (node.type === 'element') {
    const el = node as Element
    for (const attr of ['href', 'src', 'cite'] as const) {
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
