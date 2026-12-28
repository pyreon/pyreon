import {
  breakCodeFences,
  markdownLinkDestination,
  sanitizeCodeLanguage,
  sanitizeHref,
  sanitizeImageSrc,
} from '../sanitize'
import type { DocNode, DocumentRenderer, RenderOptions, DocTableColumn } from '../types'
import { getInlineRuns, getTextContent, hasLinkRun, imagePlaceholderText, warnUnknownNodeType } from '../nodes'

/**
 * Discord renderer — outputs embed JSON for Discord webhooks/bots.
 * Uses Discord's markdown subset and embed structure.
 */

function resolveColumn(col: string | DocTableColumn): DocTableColumn {
  return typeof col === 'string' ? { header: col } : col
}

/**
 * Escape user text for Discord markdown. Discord's parser removes a
 * backslash before ANY non-alphanumeric character, so escaping the markup
 * characters is invisible: emphasis (`*` `_` `~`), spoilers (`|`), code
 * spans (`` ` ``), masked links (`[` `]` `(` `)`), mentions / timestamps
 * (`<` `>`), plus line-start headings, quotes and list bullets.
 */
function discordEscape(text: string): string {
  // Skip both passes when the text holds none of the inline markup characters
  // and none of the line-start markers (`#` `>` `+` `-`) the second pass keys on.
  if (!/[\\`*_~|[\]()<>#+-]/.test(text)) return text
  return text
    .replace(/[\\`*_~|[\]()<>]/g, '\\$&')
    // Each line reads its own indentation only, so blank lines are read once.
    .replace(/^([^\S\n\r\u2028\u2029]*)([#>+-])/gm, '$1\\$2')
}

/** `[label](dest)`, or just the label when the href was rejected. */
function discordLink(label: string, href: string): string {
  return href ? `[${label}](${markdownLinkDestination(href)})` : label
}

interface DiscordField {
  name: string
  value: string
  inline?: boolean
}

/** Extract the first h1 title and first HTTP image from the tree. */
function extractMeta(node: DocNode): { title?: string; imageUrl?: string } {
  if (node.type === 'heading') {
    const level = (node.props.level as number) ?? 1
    if (level === 1) return { title: getTextContent(node.children) }
  }
  if (node.type === 'image') {
    const src = sanitizeImageSrc(node.props.src as string)
    if (src.startsWith('http')) return { imageUrl: src }
  }
  for (const child of node.children) {
    if (typeof child !== 'string') {
      const result = extractMeta(child)
      if (result.title || result.imageUrl) return result
    }
  }
  return {}
}

function nodeToMarkdown(
  node: DocNode,
  meta: { title?: string; imageUrl?: string },
): { content: string; fields: DiscordField[] } {
  const p = node.props
  let content = ''
  const fields: DiscordField[] = []

  switch (node.type) {
    case 'document':
    case 'page':
    case 'section':
    case 'row':
    case 'column':
      for (const child of node.children) {
        if (typeof child !== 'string') {
          const result = nodeToMarkdown(child, meta)
          content += result.content
          fields.push(...result.fields)
        }
      }
      break

    case 'heading': {
      const text = getTextContent(node.children)
      const level = (p.level as number) ?? 1
      // Skip the first h1 — it's used as embed title
      if (level === 1 && text === meta.title) {
        break
      }
      content += `**${discordEscape(text)}**\n\n`
      break
    }

    case 'text': {
      // Inline <Link> children keep their href as masked links (pre-fix
      // the paragraph was flattened and the href silently dropped).
      const runs = getInlineRuns(node.children)
      let text = hasLinkRun(runs)
        ? runs
            .map((r) =>
              r.href !== undefined ? discordLink(discordEscape(r.text), r.href) : discordEscape(r.text),
            )
            .join('')
        : discordEscape(getTextContent(node.children))
      if (p.bold) text = `**${text}**`
      if (p.italic) text = `*${text}*`
      if (p.strikethrough) text = `~~${text}~~`
      content += `${text}\n\n`
      break
    }

    case 'link': {
      const href = sanitizeHref(p.href as string)
      const text = discordEscape(getTextContent(node.children))
      content += `${discordLink(text, href)}\n\n`
      break
    }

    case 'image': {
      const src = sanitizeImageSrc(p.src as string)
      // The first http image is embedded as embed.image via extractMeta.
      // Every OTHER image (a data: URI — e.g. a chart snapshot from
      // createDocument().chart() — or a second http image) cannot be
      // embedded; emit its alt/caption as placeholder text instead of
      // silently dropping it.
      if (src !== meta.imageUrl) {
        content += `_${discordEscape(imagePlaceholderText(p))}_\n\n`
      }
      break
    }

    case 'table': {
      const columns = ((p.columns ?? []) as (string | DocTableColumn)[]).map(resolveColumn)
      const rows = (p.rows ?? []) as (string | number)[][]

      // Use Discord embed fields for small tables
      if (columns.length <= 3 && rows.length <= 10) {
        for (const [colIdx, col] of columns.entries()) {
          const values = rows.map((row) => discordEscape(String(row[colIdx] ?? ''))).join('\n')
          fields.push({
            name: col.header,
            value: values || '-',
            inline: true,
          })
        }
      } else {
        // Fallback to code block for large tables
        const header = columns.map((c) => c.header).join(' | ')
        const separator = columns.map(() => '---').join(' | ')
        const body = rows.map((row) => row.map((c) => String(c ?? '')).join(' | ')).join('\n')
        content += `\`\`\`\n${breakCodeFences(`${header}\n${separator}\n${body}`)}\n\`\`\`\n\n`
      }
      break
    }

    case 'list': {
      const ordered = p.ordered as boolean | undefined
      const items = node.children
        .filter((c): c is DocNode => typeof c !== 'string')
        .map((item, i) => {
          const prefix = ordered ? `${i + 1}.` : '•'
          return `${prefix} ${discordEscape(getTextContent(item.children))}`
        })
        .join('\n')
      content += `${items}\n\n`
      break
    }

    case 'code': {
      const lang = sanitizeCodeLanguage(p.language as string | undefined)
      const text = breakCodeFences(getTextContent(node.children))
      content += `\`\`\`${lang}\n${text}\n\`\`\`\n\n`
      break
    }

    case 'divider':
    case 'page-break':
      content += '───────────\n\n'
      break

    case 'button': {
      const href = sanitizeHref(p.href as string)
      const text = discordEscape(getTextContent(node.children))
      content += `${discordLink(`**${text}**`, href)}\n\n`
      break
    }

    case 'quote': {
      const text = discordEscape(getTextContent(node.children))
      content += `> ${text}\n\n`
      break
    }

    case 'spacer':
      // No equivalent in a Discord embed — deliberate skip
      // (matches slack/google-chat's explicit documented skip).
      break

    // An orphan list-item (outside a <List>) degrades to its text content
    // instead of silently dropping.
    case 'list-item':
      content += `${discordEscape(getTextContent(node.children))}\n\n`
      break

    default:
      warnUnknownNodeType('discord', node.type)
      break
  }

  return { content, fields }
}

export const discordRenderer: DocumentRenderer = {
  async render(node: DocNode, _options?: RenderOptions): Promise<string> {
    const meta = extractMeta(node)
    const { content, fields } = nodeToMarkdown(node, meta)

    const embed: Record<string, unknown> = {
      title: meta.title ?? (node.props.title as string) ?? undefined,
      description: content.trim() || undefined,
      color: 0x4f46e5,
    }

    if (fields.length > 0) embed.fields = fields
    if (meta.imageUrl) embed.image = { url: meta.imageUrl }

    return JSON.stringify({ embeds: [embed] }, null, 2)
  },
}
