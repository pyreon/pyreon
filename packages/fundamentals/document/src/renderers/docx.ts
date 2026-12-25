import { sanitizeHref, sanitizeXmlColor } from '../sanitize'
import type {
  DocNode,
  DocumentRenderer,
  PageOrientation,
  PageSize,
  RenderOptions,
  DocTableColumn,
} from '../types'
import { getInlineRuns, getTextContent, hasLinkRun, warnUnknownNodeType } from '../nodes'

/**
 * DOCX renderer — lazy-loads the 'docx' npm package on first use.
 */

function resolveColumn(col: string | DocTableColumn): DocTableColumn {
  return typeof col === 'string' ? { header: col } : col
}

/** Parse a data URL and return the base64 data and media type, or null for external URLs. */
function parseDataUrl(src: string): { data: string; mime: string } | null {
  const match = src.match(/^data:(image\/[^;]+);base64,(.+)$/)
  if (!match) return null
  return { mime: match[1]!, data: match[2]! }
}

/**
 * Portable base64 → Uint8Array decode. `Buffer` is Node-only — a bare
 * `Buffer.from(...)` throws `Buffer is not defined` in every browser
 * bundle (the DOCX renderer is documented to run client-side for
 * `download()`). Prefer the web-standard `atob` (browsers, Node ≥ 16,
 * Bun, workerd) and fall back to `Buffer` for exotic Node builds.
 */
function base64ToUint8Array(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  }
  return new Uint8Array(Buffer.from(b64, 'base64'))
}

/** Convert page size name to DOCX page dimensions in twips (1 inch = 1440 twips). */
function getPageSize(
  size?: PageSize,
  orientation?: PageOrientation,
): { width: number; height: number } | undefined {
  if (!size) return undefined
  const sizes: Record<string, { width: number; height: number }> = {
    A4: { width: 11906, height: 16838 },
    A3: { width: 16838, height: 23811 },
    A5: { width: 8391, height: 11906 },
    letter: { width: 12240, height: 15840 },
    legal: { width: 12240, height: 20160 },
    tabloid: { width: 15840, height: 24480 },
  }
  const dims = sizes[size]
  if (!dims) return undefined
  if (orientation === 'landscape') {
    return { width: dims.height, height: dims.width }
  }
  return dims
}

/** Convert margin prop to DOCX section margin (in twips, 1pt ~= 20 twips). */
function getPageMargins(
  margin?: number | [number, number] | [number, number, number, number],
): object | undefined {
  if (margin == null) return undefined
  if (typeof margin === 'number') {
    const twips = margin * 20
    return { top: twips, right: twips, bottom: twips, left: twips }
  }
  if (margin.length === 2) {
    return {
      top: margin[0] * 20,
      right: margin[1] * 20,
      bottom: margin[0] * 20,
      left: margin[1] * 20,
    }
  }
  return {
    top: margin[0] * 20,
    right: margin[1] * 20,
    bottom: margin[2] * 20,
    left: margin[3] * 20,
  }
}

/** Map percentage column width to DOCX table column width. */
function getColumnWidth(width?: number | string): { size: number; type: unknown } | undefined {
  if (width == null) return undefined
  if (typeof width === 'number') return undefined
  const match = width.match(/^(\d+)%$/)
  if (!match) return undefined
  return { size: Number.parseInt(match[1]!, 10) * 100, type: 'pct' as unknown }
}

/** Shared context passed to per-node-type render helpers. */
interface DocxCtx {
  docx: typeof import('docx')
  children: unknown[]
  alignmentMap: (align?: string) => unknown
  processListItems: (n: DocNode, listRef: string, level: number, ordered: boolean) => void
  nextListId: () => string
  /** RTL rendering (options.direction === 'rtl') — adds bidirectional to every text paragraph. */
  rtl: boolean
}

/** Paragraph-level RTL flag — `bidirectional` emits `<w:bidi/>` in OOXML. */
function rtlProps(ctx: DocxCtx): { bidirectional: true } | Record<never, never> {
  return ctx.rtl ? { bidirectional: true } : {}
}

function renderHeading(ctx: DocxCtx, n: DocNode): void {
  const { docx, children, alignmentMap } = ctx
  const p = n.props
  const level = (p.level as number) ?? 1
  const headingMap: Record<number, unknown> = {
    1: docx.HeadingLevel.HEADING_1,
    2: docx.HeadingLevel.HEADING_2,
    3: docx.HeadingLevel.HEADING_3,
    4: docx.HeadingLevel.HEADING_4,
    5: docx.HeadingLevel.HEADING_5,
    6: docx.HeadingLevel.HEADING_6,
  }
  children.push(
    new docx.Paragraph({
      heading: (headingMap[level] ?? docx.HeadingLevel.HEADING_1) as any,
      children: [
        new docx.TextRun({
          text: getTextContent(n.children),
          bold: true,
          color: sanitizeXmlColor(p.color as string),
        }),
      ],
      alignment: alignmentMap(p.align as string) as any,
      ...rtlProps(ctx),
    }),
  )
}

function renderTextNode(ctx: DocxCtx, n: DocNode): void {
  const { docx, children, alignmentMap } = ctx
  const p = n.props
  const runStyle = {
    ...(p.bold != null ? { bold: p.bold as boolean } : {}),
    ...(p.italic != null ? { italics: p.italic as boolean } : {}),
    ...(p.underline ? { underline: {} } : {}),
    ...(p.strikethrough != null ? { strike: p.strikethrough as boolean } : {}),
    ...(p.size != null ? { size: (p.size as number) * 2 } : {}),
  }
  const runs = getInlineRuns(n.children)
  // Zero-link fast path stays byte-identical to the old single-TextRun shape.
  const paraChildren = hasLinkRun(runs)
    ? runs.map((r) =>
        r.href !== undefined
          ? new docx.ExternalHyperlink({
              children: [
                new docx.TextRun({
                  text: r.text,
                  ...runStyle,
                  style: 'Hyperlink',
                }),
              ],
              link: r.href,
            })
          : new docx.TextRun({
              text: r.text,
              ...runStyle,
              color: sanitizeXmlColor(p.color as string, '333333'),
            }),
      )
    : [
        new docx.TextRun({
          text: getTextContent(n.children),
          ...runStyle,
          color: sanitizeXmlColor(p.color as string, '333333'),
        }),
      ]
  children.push(
    new docx.Paragraph({
      children: paraChildren,
      alignment: alignmentMap(p.align as string) as any,
      spacing: { after: 120 },
      ...rtlProps(ctx),
    }),
  )
}

function renderLink(ctx: DocxCtx, n: DocNode): void {
  const { docx, children } = ctx
  const p = n.props
  const href = sanitizeHref(p.href as string)
  const run = new docx.TextRun({
    text: getTextContent(n.children),
    color: sanitizeXmlColor(p.color as string, '4f46e5'),
    underline: { type: docx.UnderlineType.SINGLE },
  })
  // A rejected href renders the label without a hyperlink (an empty
  // relationship target otherwise) — #4365.
  children.push(
    new docx.Paragraph({
      children: [href ? new docx.ExternalHyperlink({ link: href, children: [run] }) : run],
    }),
  )
}

function renderImage(ctx: DocxCtx, n: DocNode): void {
  const { docx, children, alignmentMap } = ctx
  const p = n.props
  const src = p.src as string
  const parsed = parseDataUrl(src)

  if (parsed) {
    const imgWidth = (p.width as number) ?? 300
    const imgHeight = (p.height as number) ?? 200
    children.push(
      new docx.Paragraph({
        children: [
          new docx.ImageRun({
            data: base64ToUint8Array(parsed.data),
            transformation: { width: imgWidth, height: imgHeight },
            type: parsed.mime === 'image/png' ? 'png' : 'jpg',
          }),
        ],
        alignment: alignmentMap(p.align as string) as any,
      }),
    )
    if (p.caption) {
      children.push(
        new docx.Paragraph({
          children: [
            new docx.TextRun({
              text: p.caption as string,
              italics: true,
              size: 20,
              color: '666666',
            }),
          ],
          alignment: alignmentMap(p.align as string) as any,
          spacing: { after: 120 },
        }),
      )
    }
  } else {
    const alt = (p.alt as string) ?? 'Image'
    const caption = p.caption ? ` — ${p.caption}` : ''
    children.push(
      new docx.Paragraph({
        children: [
          new docx.TextRun({
            text: `[${alt}${caption}]`,
            italics: true,
            color: '999999',
          }),
        ],
      }),
    )
  }
}

function renderDocxTable(ctx: DocxCtx, n: DocNode): void {
  const { docx, children, alignmentMap } = ctx
  const p = n.props
  const columns = ((p.columns ?? []) as (string | DocTableColumn)[]).map(resolveColumn)
  const rows = (p.rows ?? []) as (string | number)[][]
  const hs = p.headerStyle as { background?: string; color?: string } | undefined
  const bordered = p.bordered as boolean | undefined
  const borderStyle = bordered
    ? { style: docx.BorderStyle.SINGLE, size: 1, color: 'DDDDDD' }
    : undefined
  const cellBorders = borderStyle
    ? {
        top: borderStyle,
        bottom: borderStyle,
        left: borderStyle,
        right: borderStyle,
      }
    : undefined

  const headerRow = new docx.TableRow({
    tableHeader: true,
    children: columns.map(
      (col) =>
        new docx.TableCell({
          children: [
            new docx.Paragraph({
              children: [
                new docx.TextRun({
                  text: col.header,
                  bold: true,
                  color: sanitizeXmlColor(hs?.color),
                }),
              ],
              alignment: alignmentMap(col.align) as any,
            }),
          ],
          ...(hs?.background
            ? {
                shading: {
                  fill: sanitizeXmlColor(hs.background),
                  type: docx.ShadingType.SOLID,
                },
              }
            : {}),
          ...(cellBorders != null ? { borders: cellBorders } : {}),
          width: getColumnWidth(col.width as string | undefined) as any,
        }),
    ),
  })

  const dataRows = rows.map(
    (row, rowIdx) =>
      new docx.TableRow({
        children: columns.map(
          (col, colIdx) =>
            new docx.TableCell({
              children: [
                new docx.Paragraph({
                  children: [new docx.TextRun({ text: String(row[colIdx] ?? '') })],
                  alignment: alignmentMap(col.align) as any,
                }),
              ],
              ...(p.striped && rowIdx % 2 === 1
                ? { shading: { fill: 'F9F9F9', type: docx.ShadingType.SOLID } }
                : {}),
              ...(cellBorders != null ? { borders: cellBorders } : {}),
              width: getColumnWidth(col.width as string | undefined) as any,
            }),
        ),
      }),
  )

  if (p.caption) {
    children.push(
      new docx.Paragraph({
        children: [
          new docx.TextRun({
            text: p.caption as string,
            italics: true,
            size: 20,
          }),
        ],
        spacing: { after: 60 },
      }),
    )
  }

  children.push(
    new docx.Table({
      rows: [headerRow, ...dataRows],
      width: { size: 100, type: docx.WidthType.PERCENTAGE },
    }),
  )
  children.push(new docx.Paragraph({ text: '', spacing: { after: 120 } }))
}

function renderList(ctx: DocxCtx, n: DocNode): void {
  const { docx, children, processListItems, nextListId } = ctx
  const ordered = n.props.ordered as boolean | undefined
  const listRef = nextListId()
  processListItems(n, listRef, 0, ordered ?? false)
  children.push(new docx.Paragraph({ text: '', spacing: { after: 60 } }))
}

function renderButtonOrQuote(ctx: DocxCtx, n: DocNode): void {
  const { docx, children } = ctx
  const p = n.props
  const text = getTextContent(n.children)
  if (n.type === 'button') {
    const href = sanitizeHref(p.href as string)
    const run = new docx.TextRun({
      text,
      bold: true,
      color: '4F46E5',
      underline: { type: docx.UnderlineType.SINGLE },
    })
    children.push(
      new docx.Paragraph({
        // Rejected href → the label without a hyperlink (#4365).
        children: [href ? new docx.ExternalHyperlink({ link: href, children: [run] }) : run],
        spacing: { after: 120 },
      }),
    )
  } else {
    children.push(
      new docx.Paragraph({
        children: [new docx.TextRun({ text, italics: true, color: '555555' })],
        indent: { left: 720 },
        border: {
          left: {
            style: docx.BorderStyle.SINGLE,
            size: 6,
            color: sanitizeXmlColor(p.borderColor as string, 'DDDDDD'),
          },
        },
        spacing: { after: 120 },
        ...rtlProps(ctx),
      }),
    )
  }
}

export const docxRenderer: DocumentRenderer = {
  async render(node: DocNode, options?: RenderOptions): Promise<Uint8Array> {
    let docx: typeof import('docx')
    try {
      docx = await import('docx')
    } catch {
      throw new Error(
        '[@pyreon/document] DOCX renderer requires "docx" package. Install it: bun add docx (or npm/pnpm/yarn)',
      )
    }
    const children: unknown[] = []
    let listCounter = 0
    const rtl = options?.direction === 'rtl'

    function alignmentMap(align?: string): unknown {
      if (!align) return undefined
      const map: Record<string, unknown> = {
        left: docx.AlignmentType.LEFT,
        center: docx.AlignmentType.CENTER,
        right: docx.AlignmentType.RIGHT,
        justify: docx.AlignmentType.JUSTIFIED,
      }
      return map[align]
    }

    function processListItems(n: DocNode, listRef: string, level: number, ordered: boolean): void {
      const items = n.children.filter((c): c is DocNode => typeof c !== 'string')
      for (const item of items) {
        const nestedList = item.children.find(
          (c): c is DocNode => typeof c !== 'string' && (c as DocNode).type === 'list',
        )
        const textChildren = item.children.filter(
          (c) => typeof c === 'string' || (c as DocNode).type !== 'list',
        )
        children.push(
          new docx.Paragraph({
            children: [new docx.TextRun({ text: getTextContent(textChildren) })],
            ...(ordered ? { numbering: { reference: listRef, level } } : { bullet: { level } }),
            ...(rtl ? { bidirectional: true } : {}),
          }),
        )
        if (nestedList) {
          const nestedOrdered = (nestedList as DocNode).props.ordered as boolean | undefined
          processListItems(nestedList as DocNode, listRef, level + 1, nestedOrdered ?? false)
        }
      }
    }

    const ctx: DocxCtx = {
      docx,
      children,
      alignmentMap,
      processListItems,
      nextListId: () => `list-${listCounter++}`,
      rtl,
    }

    function processNode(n: DocNode): void {
      switch (n.type) {
        case 'document':
        case 'page':
        case 'section':
        case 'row':
        case 'column':
          for (const child of n.children) {
            if (typeof child !== 'string') processNode(child)
            else children.push(new docx.Paragraph({ text: child }))
          }
          break
        case 'heading':
          renderHeading(ctx, n)
          break
        case 'text':
          renderTextNode(ctx, n)
          break
        case 'link':
          renderLink(ctx, n)
          break
        case 'image':
          renderImage(ctx, n)
          break
        case 'table':
          renderDocxTable(ctx, n)
          break
        case 'list':
          renderList(ctx, n)
          break
        case 'code':
          children.push(
            new docx.Paragraph({
              children: [
                new docx.TextRun({
                  text: getTextContent(n.children),
                  font: 'Courier New',
                  size: 20,
                }),
              ],
              shading: { fill: 'F5F5F5', type: docx.ShadingType.SOLID },
              spacing: { after: 120 },
              ...rtlProps(ctx),
            }),
          )
          break
        case 'divider':
          children.push(
            new docx.Paragraph({
              border: {
                bottom: {
                  style: docx.BorderStyle.SINGLE,
                  size: (n.props.thickness as number | undefined) ?? 1,
                  color: sanitizeXmlColor(n.props.color as string, 'DDDDDD'),
                },
              },
              spacing: { before: 120, after: 120 },
            }),
          )
          break
        case 'spacer':
          children.push(
            new docx.Paragraph({
              text: '',
              spacing: { after: (n.props.height as number) * 20 },
            }),
          )
          break
        case 'button':
        case 'quote':
          renderButtonOrQuote(ctx, n)
          break
        case 'page-break':
          // DOCX is a paginated format — a PageBreak must force a real
          // page break, not be silently dropped. `docx.PageBreak` emits
          // `<w:br w:type="page"/>` inside its paragraph.
          children.push(new docx.Paragraph({ children: [new docx.PageBreak()] }))
          break
        // An orphan list-item (outside a <List>) degrades to its text
        // content instead of silently dropping.
        case 'list-item':
          children.push(
            new docx.Paragraph({
              children: [new docx.TextRun({ text: getTextContent(n.children) })],
              spacing: { after: 120 },
              ...rtlProps(ctx),
            }),
          )
          break
        default:
          warnUnknownNodeType('docx', n.type)
          break
      }
    }

    processNode(node)

    // Build numbering configs for all lists
    const numberingConfigs: unknown[] = []
    for (let i = 0; i < listCounter; i++) {
      numberingConfigs.push({
        reference: `list-${i}`,
        levels: Array.from({ length: 9 }, (_, level) => ({
          level,
          format: docx.LevelFormat.DECIMAL,
          text: `%${level + 1}.`,
          alignment: docx.AlignmentType.LEFT,
          style: {
            paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } },
          },
        })),
      })
    }

    // Extract page properties from first page node
    const pageNode =
      node.type === 'document'
        ? (node.children.find(
            (c): c is DocNode => typeof c !== 'string' && (c as DocNode).type === 'page',
          ) as DocNode | undefined)
        : node.type === 'page'
          ? node
          : undefined

    const pageProps = pageNode?.props ?? {}
    const pageDims = getPageSize(
      pageProps.size as PageSize | undefined,
      pageProps.orientation as PageOrientation | undefined,
    )
    const pageMargins = getPageMargins(
      pageProps.margin as number | [number, number] | [number, number, number, number] | undefined,
    )

    function buildHeaderFooter(contentNode: DocNode | undefined): unknown[] | undefined {
      if (!contentNode) return undefined
      const text = getTextContent(contentNode.children)
      if (!text) return undefined
      return [
        new docx.Paragraph({
          children: [new docx.TextRun({ text, size: 18, color: '999999' })],
          alignment: docx.AlignmentType.CENTER,
        }),
      ]
    }

    const headerContent = buildHeaderFooter(pageProps.header as DocNode | undefined)
    const footerContent = buildHeaderFooter(pageProps.footer as DocNode | undefined)

    const sectionProperties: Record<string, unknown> = {}
    if (pageDims) {
      sectionProperties.page = { size: pageDims, margin: pageMargins }
    } else if (pageMargins) {
      sectionProperties.page = { margin: pageMargins }
    }

    // Document metadata — `node` is the root document DocNode and
    // its props were populated by extractDocumentTree from
    // DocDocument's `_documentProps` (supports both plain strings
    // and reactive accessors).
    //
    // The `docx` library writes these to the .docx file's
    // `docProps/core.xml` metadata sheet (the OOXML CoreProperties
    // schema), visible in Word's File > Properties > Summary tab,
    // LibreOffice's Properties dialog, etc. Verified end-to-end by
    // unzipping a generated .docx and inspecting the XML — see
    // `src/tests/integration.test.ts > "DOCX core.xml contains
    // dc:title / dc:creator / dc:subject / cp:keywords"`.
    //
    // The DocNode's `author` prop maps to DOCX's `creator` field
    // (the OOXML term for the original author). The `keywords`
    // prop is `string[]` on the DocNode but DOCX wants a single
    // comma-separated string, so we join.
    //
    // `description` is intentionally NOT passed even though the
    // docx library accepts it — `DocumentProps` doesn't expose a
    // `description` field, so wiring it here would be dead code.
    // If a future PR widens `DocumentProps` with `description`,
    // add the corresponding line here.
    const docTitle = node.props.title as string | undefined
    const docAuthor = node.props.author as string | undefined
    const docSubject = node.props.subject as string | undefined
    const docKeywords = node.props.keywords as string[] | undefined

    const doc = new docx.Document({
      ...(docTitle ? { title: docTitle } : {}),
      ...(docSubject ? { subject: docSubject } : {}),
      ...(docAuthor ? { creator: docAuthor } : {}),
      ...(docKeywords && docKeywords.length > 0 ? { keywords: docKeywords.join(', ') } : {}),
      numbering: (numberingConfigs.length > 0 ? { config: numberingConfigs } : undefined) as any,
      sections: [
        {
          properties: sectionProperties,
          ...(headerContent
            ? {
                headers: {
                  default: new docx.Header({ children: headerContent as any }),
                },
              }
            : {}),
          ...(footerContent
            ? {
                footers: {
                  default: new docx.Footer({ children: footerContent as any }),
                },
              }
            : {}),
          children: children as any,
        },
      ],
    })

    // toArrayBuffer, not toBuffer: toBuffer asks JSZip for a Node `Buffer`
    // ("nodebuffer") and throws in a browser, where download() runs.
    // An ArrayBuffer is available in every runtime (docx >= 9.7.1).
    return new Uint8Array(await docx.Packer.toArrayBuffer(doc))
  },
}
