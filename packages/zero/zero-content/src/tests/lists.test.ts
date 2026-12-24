/**
 * Lists on a page have CommonMark's markup: the texts of a tight list stand directly in the `<li>`, and only a
 * loose list has paragraphs. The feed renders the same markdown through `mdast-util-to-hast`, so for every list
 * without a checkbox the page and the feed must agree.
 *
 * Every case runs the real pipeline (see `helpers/render-page.ts`).
 */
import { afterAll, describe, expect, it } from 'vitest'
import { markdownToFeedHtml } from '../seo/feed-html'
import { body, pageRenderer } from './helpers/render-page'

const pages = pageRenderer('lists')

afterAll(pages.cleanUp)

/** What the page holds, without its `<article>`. */
async function page(md: string): Promise<string> {
  const { html } = await pages.render(md)

  return body(html).replace(/^<article[^>]*>|<\/article>$/g, '')
}

/** `toHast` puts a line break around every block, and the page a space between two blocks of a tight item. No browser shows either. */
function oneLine(html: string): string {
  return html.replace(/\s*(<\/?(?:ul|ol|li|p|blockquote|hr)\b[^>]*>)\s*/g, '$1')
}

const BOX = '<input type="checkbox" disabled />'
const CHECKED = '<input type="checkbox" checked disabled />'

describe('lists have the markup of CommonMark', () => {
  it.each([
    ['tight', '- a\n- **b** and [c](https://x.dev/c)\n', '<ul><li>a</li><li><strong>b</strong> and <a href="https://x.dev/c">c</a></li></ul>'],
    ['numbered from 3', '3. a\n4. b\n', '<ol start="3"><li>a</li><li>b</li></ol>'],
    ['a blank line between the items', '- a\n\n- b\n', '<ul><li><p>a</p></li><li><p>b</p></li></ul>'],
    ['two paragraphs in one item', '- a\n\n  more\n- b\n', '<ul><li><p>a</p><p>more</p></li><li><p>b</p></li></ul>'],
    ['nested', '- a\n  - x\n    1. y\n- b\n', '<ul><li>a<ul><li>x<ol><li>y</li></ol></li></ul></li><li>b</li></ul>'],
    ['a loose list in a tight one', '- a\n  - x\n\n  - y\n- b\n', '<ul><li>a<ul><li><p>x</p></li><li><p>y</p></li></ul></li><li>b</li></ul>'],
    ['a tight list in a loose one', '- a\n  - x\n  - y\n\n- b\n', '<ul><li><p>a</p><ul><li>x</li><li>y</li></ul></li><li><p>b</p></li></ul>'],
    ['a quote in a tight item', '- a\n  > q\n- b\n', '<ul><li>a<blockquote><p>q</p></blockquote></li><li>b</li></ul>'],
  ])('%s', async (_, md, expected) => {
    expect(oneLine(await page(md))).toBe(expected)
    expect(oneLine(markdownToFeedHtml(md, 'https://x.dev/'))).toBe(expected)
  })

  it('a code block in a tight item stands between its texts', async () => {
    const html = await page('- a\n  ```ts\n  x\n  ```\n  b\n')
    expect(html).toMatch(/^<ul><li>a <div [\s\S]*<\/div> b<\/li><\/ul>$/)
  })

  it.each([
    ['an expression', '- total\n  {1 + 1}\n  files\n', 'total 2 files'],
    ['a comment', '- before\n  {/* note */}\n  after\n', 'before after'],
    ['a component', '- press\n  <kbd>K</kbd>\n  now\n', 'press K now'],
  ])('words stay apart around %s', async (_, md, words) => {
    const text = (await page(md)).replace(/<[^>]+>/g, '')
    expect(text.replace(/\s+/g, ' ').trim()).toBe(words)
  })

  it('words stay apart around inline math', async () => {
    const html = await page('- energy\n  :::math{inline}\n  E\n  :::\n  here\n')
    expect(html).toMatch(/^<ul><li>energy <.*> here<\/li><\/ul>$/s)
  })
})

describe('checklists', () => {
  it('the text of a task is the label of its checkbox', async () => {
    expect(await page('- [x] done, see [l](https://x.dev/l)\n- [ ] todo\n- plain\n')).toBe(
      '<ul class="contains-task-list">'
      + `<li class="task-list-item"><label>${CHECKED} done, see <a href="https://x.dev/l">l</a></label></li>`
      + `<li class="task-list-item"><label>${BOX} todo</label></li>`
      + '<li>plain</li></ul>',
    )
  })

  it('in a loose list the box stands in the first paragraph, beside its text', async () => {
    expect(await page('- [x] done\n\n  more\n- [ ] todo\n')).toBe(
      '<ul class="contains-task-list">'
      + `<li class="task-list-item"><p><label>${CHECKED} done</label></p><p>more</p></li>`
      + `<li class="task-list-item"><p><label>${BOX} todo</label></p></li></ul>`,
    )
  })

  it('a link definition may stand before the text', async () => {
    expect(await page('- [ref]: /u\n  [x] done\n')).toBe(
      `<ul class="contains-task-list"><li class="task-list-item"><label>${CHECKED} done</label></li></ul>`,
    )
  })

  it('the label ends before a nested list', async () => {
    expect(oneLine(await page('1. [ ] a\n   - [x] x\n   - y\n2. b\n'))).toBe(
      `<ol class="contains-task-list"><li class="task-list-item"><label>${BOX} a</label>`
      + `<ul class="contains-task-list"><li class="task-list-item"><label>${CHECKED} x</label></li><li>y</li></ul>`
      + '</li><li>b</li></ol>',
    )
  })

  it('the label ends before a code block', async () => {
    const html = await page('- [ ] run\n  ```sh\n  x\n  ```\n')
    expect(html).toContain(`<li class="task-list-item"><label>${BOX} run</label> <div `)
  })

  it('a list without a task has no class', async () => {
    expect(oneLine(await page('- a\n  - [ ] b\n'))).toContain('<ul><li>a<ul class="contains-task-list">')
  })
})

describe('a callout keeps its own paragraphs', () => {
  it('in a tight list item', async () => {
    const html = await page('- a\n  :::note\n  one\n  :::\n- b\n')
    expect(html).toMatch(/^<ul><li>a <(?:div|aside)\b/)
    expect(html).toContain('<p>one</p>')
    expect(html).toContain('<li>b</li>')
  })

  it.each([
    ['a callout in a callout', '::::tip[Outer]\nout\n\n:::note\ninner\n:::\n::::\n'],
    ['details in details', '::::details[Outer]\nout\n\n:::details[Inner]\ninner\n:::\n::::\n'],
    ['details in a callout', '::::tip\nout\n\n:::details[Inner]\ninner\n:::\n::::\n'],
    ['a callout in details', '::::details[Outer]\nout\n\n:::note\ninner\n:::\n::::\n'],
  ])('%s', async (_, md) => {
    const html = await page(md)
    expect(html).toContain('<p>out</p>')
    expect(html).toContain('<p>inner</p>')
    expect(html).not.toContain('unhandled')
  })

  it('formatted words of a `[label]` stay in the title', async () => {
    const html = await page(':::warning[Use **one** `key` in {"children"}]\nbody\n:::\n')
    expect(html).toContain('Use one key in &quot;children&quot;')
  })

  it.each(['[]', '[  ]'])('an empty label (`:::details%s`) leaves nothing behind', async (label) => {
    const html = await page(`:::details${label}\nbody\n:::\n`)
    expect(html).toContain('<p>body</p>')
    expect(html.match(/<p>/g)).toHaveLength(1)
  })
})
