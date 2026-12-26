import { escapeXml as esc, sanitizeHref } from '../sanitize'
import type { DocNode, DocumentRenderer, RenderOptions, DocTableColumn } from '../types'
import { getInlineRuns, getTextContent, hasLinkRun, imagePlaceholderText, warnUnknownNodeType } from '../nodes'

/**
 * Telegram renderer — outputs HTML using Telegram's supported subset.
 * Telegram Bot API supports: <b>, <i>, <u>, <s>, <a>, <code>, <pre>, <blockquote>.
 * No tables, no images inline — images sent separately via sendPhoto.
 */

function resolveColumn(col: string | DocTableColumn): DocTableColumn {
  return typeof col === 'string' ? { header: col } : col
}

function renderNode(node: DocNode): string {
  const p = node.props

  switch (node.type) {
    case 'document':
    case 'page':
    case 'section':
    case 'row':
    case 'column':
    {
      let acc = ''
      for (const c of node.children) acc += typeof c === 'string' ? esc(c) : renderNode(c)
      return acc
    }

    case 'heading': {
      const text = esc(getTextContent(node.children))
      return `<b>${text}</b>\n\n`
    }

    case 'text': {
      const runs = getInlineRuns(node.children)
      let text = hasLinkRun(runs)
        ? runs
            .map((r) =>
              r.href !== undefined
                ? `<a href="${esc(sanitizeHref(r.href))}">${esc(r.text)}</a>`
                : esc(r.text),
            )
            .join('')
        : esc(getTextContent(node.children))
      if (p.bold) text = `<b>${text}</b>`
      if (p.italic) text = `<i>${text}</i>`
      if (p.underline) text = `<u>${text}</u>`
      if (p.strikethrough) text = `<s>${text}</s>`
      return `${text}\n\n`
    }

    case 'link': {
      const href = sanitizeHref(p.href as string)
      const text = esc(getTextContent(node.children))
      return href ? `<a href="${esc(href)}">${text}</a>\n\n` : `${text}\n\n`
    }

    case 'image':
      // Telegram doesn't support inline images in HTML (images are sent
      // separately via sendPhoto) — emit the alt/caption as placeholder
      // text instead of silently dropping.
      return `<i>${esc(imagePlaceholderText(p))}</i>\n\n`

    case 'table': {
      const columns = ((p.columns ?? []) as (string | DocTableColumn)[]).map(resolveColumn)
      const rows = (p.rows ?? []) as (string | number)[][]

      // Render as preformatted text since Telegram has no table support
      const header = columns.map((c) => c.header).join(' | ')
      const separator = columns.map(() => '---').join('-+-')
      const body = rows.map((row) => row.map((c) => String(c ?? '')).join(' | ')).join('\n')

      return `<pre>${esc(header)}\n${esc(separator)}\n${esc(body)}</pre>\n\n`
    }

    case 'list': {
      const ordered = p.ordered as boolean | undefined
      const items = node.children
        .filter((c): c is DocNode => typeof c !== 'string')
        .map((item, i) => {
          const prefix = ordered ? `${i + 1}.` : '•'
          return `${prefix} ${esc(getTextContent(item.children))}`
        })
        .join('\n')
      return `${items}\n\n`
    }

    case 'code': {
      const lang = (p.language as string) ?? ''
      const text = esc(getTextContent(node.children))
      if (lang) {
        return `<pre><code class="language-${esc(lang)}">${text}</code></pre>\n\n`
      }
      return `<pre>${text}</pre>\n\n`
    }

    case 'divider':
    case 'page-break':
      return '───────────\n\n'

    case 'spacer':
      return '\n'

    case 'button': {
      const href = sanitizeHref(p.href as string)
      const text = esc(getTextContent(node.children))
      return href ? `<a href="${esc(href)}">${text}</a>\n\n` : `${text}\n\n`
    }

    case 'quote': {
      const text = esc(getTextContent(node.children))
      return `<blockquote>${text}</blockquote>\n\n`
    }

    // An orphan list-item (outside a <List>) degrades to its text content
    // instead of silently dropping.
    case 'list-item':
      return `${esc(getTextContent(node.children))}\n\n`

    default:
      warnUnknownNodeType('telegram', node.type)
      return ''
  }
}

export const telegramRenderer: DocumentRenderer = {
  async render(node: DocNode, _options?: RenderOptions): Promise<string> {
    return renderNode(node).trim()
  },
}
