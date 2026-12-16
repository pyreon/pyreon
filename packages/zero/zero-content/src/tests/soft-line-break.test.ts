/**
 * #5144 — a soft line break (a newline inside a paragraph) is whitespace, and
 * a browser shows CommonMark's soft break as one space. The emitter wrote the
 * newline into JSX text, and JSX removes whitespace that holds a newline at
 * the start or end of a text run, so a newline next to a link, emphasis or
 * inline code vanished with the space it stood for: `it.⏎[Read more]` became
 * `it.Read more`, `**bold**⏎word` became `boldword`.
 *
 * Every case runs the real pipeline — the plugin's own `transform` (remark,
 * emit-jsx, esbuild's JSX pass) — then imports the module it produced and
 * renders the page to HTML.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { h } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { renderWithHead } from '@pyreon/head/ssr'
import type { Root } from 'mdast'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { afterAll, describe, expect, it } from 'vitest'
import content from '../plugin'
import { excerptOf } from '../pipeline/word-count'

const TMP = path.join(import.meta.dirname, '__soft_break_tmp__')
const COMPONENTS = path.join(import.meta.dirname, '..', 'components')
let n = 0

interface Page {
  html: string
  headings: Array<{ level: number; text: string; slug: string }>
  excerpt: string
}

/** Markdown → the plugin's compiled module → rendered `<article>` HTML. */
async function render(md: string): Promise<Page> {
  const plugins = [content({})].flat() as Array<{ transform?: unknown }>
  let code: string | undefined
  for (const p of plugins) {
    const t = p.transform as
      | ((this: unknown, code: string, id: string) => Promise<{ code: string } | string | null | undefined>)
      | { handler: (this: unknown, code: string, id: string) => Promise<{ code: string } | null> }
      | undefined
    const fn = typeof t === 'function' ? t : t?.handler
    if (!fn) continue
    const ctx = { warn() {}, error(e: unknown) { throw e }, addWatchFile() {} }
    const r = await fn.call(ctx, md, `/virtual/soft-break-${n}.md`)
    if (r) {
      code = typeof r === 'string' ? r : r.code
      break
    }
  }
  if (code === undefined) throw new Error('no transform handled the markdown')
  // The virtual components module re-exports the built-ins; point at them.
  code = code.replace(/["']virtual:zero-content\/components\/(\w+)["']/g, (_, name: string) =>
    JSON.stringify(path.join(COMPONENTS, `${name}.tsx`)),
  )
  await fs.mkdir(TMP, { recursive: true })
  const file = path.join(TMP, `page-${n++}.js`)
  await fs.writeFile(file, code)
  const mod = (await import(/* @vite-ignore */ file)) as {
    default: ComponentFn
    headings: Page['headings']
    excerpt: string
  }
  const { html } = await renderWithHead(h(mod.default, null))

  return { html, headings: mod.headings, excerpt: mod.excerpt }
}

/** The page's HTML with the server's hydration markers taken out. */
function body(html: string): string {
  return html.replace(/<!--[^>]*-->/g, '')
}

afterAll(async () => {
  await fs.rm(TMP, { recursive: true, force: true })
})

describe('#5144 — a soft line break next to an inline element renders as one space', () => {
  it('before a link and after strong (the two shapes in the issue)', async () => {
    const { html } = await render('Players like it.\n[Read more](/x)\n\nOne **bold**\nword.\n')
    expect(body(html)).toContain('<p>Players like it. <a href="/x">Read more</a></p>')
    expect(body(html)).toContain('<p>One <strong>bold</strong> word.</p>')
  })

  it('before inline code, after emphasis, after a link, around an image', async () => {
    const { html } = await render(
      'See\n`code` here and *em*\nnext, then [a link](/l)\nand ![pic](https://example.com/p.png)\nend.\n',
    )
    expect(body(html)).toContain(
      '<p>See <code>code</code> here and <em>em</em> next, then <a href="/l">a link</a> and <img src="https://example.com/p.png" alt="pic" /> end.</p>',
    )
  })

  it('around an inline JSX element, and between two of them', async () => {
    const { html } = await render('Press\n<kbd>Ctrl</kbd>\n<kbd>C</kbd>\nto copy.\n')
    expect(body(html)).toContain('<p>Press <kbd>Ctrl</kbd> <kbd>C</kbd> to copy.</p>')
  })

  it('inside list items, blockquotes and a setext heading (and in its TOC text)', async () => {
    const { html, headings } = await render(
      '- item [l](/l)\n  more\n\n> quote **q**\n> next\n\nTitle **x**\nmore\n---\n',
    )
    expect(body(html)).toContain('<li><p>item <a href="/l">l</a> more</p></li>')
    expect(body(html)).toContain('<blockquote><p>quote <strong>q</strong> next</p></blockquote>')
    expect(body(html)).toContain('<h2 id="title-x-more">Title <strong>x</strong> more</h2>')
    expect(headings).toEqual([{ level: 2, text: 'Title x more', slug: 'title-x-more' }])
  })

  it('the spaces around a soft break collapse into the one space', async () => {
    // One trailing space (two would be a hard break) and an indented next line.
    const { html } = await render('One **bold** \n   word.\n')
    expect(body(html)).toContain('<p>One <strong>bold</strong> word.</p>')
  })

  it('a line ending inside inline code is a space, and the span keeps its own spaces', async () => {
    const { html } = await render('Run `bun run\n` now, or ``a  \n  b``.\n')
    expect(body(html)).toContain('<p>Run <code>bun run </code> now, or <code>a     b</code>.</p>')
  })
})

describe('#5144 — what must stay as it is', () => {
  it('a soft break between two plain words', async () => {
    const { html } = await render('one\ntwo\n')
    expect(body(html)).toContain('<p>one two</p>')
  })

  it('hard breaks (two trailing spaces, backslash) stay <br>, with nothing added around them', async () => {
    const { html } = await render('foo  \nbar and baz\\\nqux\n')
    expect(body(html)).toContain('<p>foo<br />bar and baz<br />qux</p>')
  })

  it('a code block keeps its newlines and indentation', async () => {
    const { html } = await render('```\nfirst\n  second\n```\n')
    expect(html).toContain('first</span></span>\n<span class="line"><span>  second')
  })

  it('block boundaries stay as they are: no text between blocks', async () => {
    const { html } = await render('# Title\n\nPara one.\n\nPara two.\n')
    expect(body(html)).toContain('</h1><p>Para one.</p><p>Para two.</p>')
  })
})

describe('#5144 — excerpts separate the words a hard break separates', () => {
  it('a hard break in the first paragraph is a space in the excerpt', () => {
    const tree = unified().use(remarkParse).parse('foo  \nbar and **b**\nc\n') as Root
    expect(excerptOf(tree)).toBe('foo bar and b c')
  })
})
