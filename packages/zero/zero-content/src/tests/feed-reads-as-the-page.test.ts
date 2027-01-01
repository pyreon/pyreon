// @vitest-environment node
/**
 * The body of a feed item is read with the grammar of the page: the reader of a
 * feed gets the text that a visitor of the page gets, whatever it is written with.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Nodes, Root } from 'mdast'
import { afterAll, describe, expect, it } from 'vitest'
import { grammar, normalizeDirectiveFences } from '../pipeline/grammar'
import { visit } from '../pipeline/visit'
import { markdownToFeedHtml } from '../seo/feed-html'
import { body, pageRenderer } from './helpers/render-page'

const pages = pageRenderer('feed_grammar')

afterAll(pages.cleanUp)

const page = async (md: string) => body((await pages.render(md)).html)
const feed = (md: string) => markdownToFeedHtml(md, 'https://x.dev/post')

const CHARACTERS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x26': '&', '#x3C': '<' }

const BOX =
  'address|article|aside|blockquote|br|button|dd|details|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul'

/** The words that HTML shows. Only the tag of a box is a space between two of them, as in a browser. */
const words = (html: string) =>
  html
    .replace(/<(\w+)[^>]* aria-hidden="true"[^>]*>[^<]*<\/\1>/g, '')
    .replace(new RegExp(`</?(?:${BOX})(?![\\w-])[^>]*>`, 'g'), ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#?\w+);/g, (whole, name: string) => CHARACTERS[name] ?? whole)
    .replace(/\s+/g, ' ')
    .trim()

/** What it is, the Markdown, its text, and the text of the page where the page adds words of its own. */
const SAMPLES: Array<[what: string, md: string, text: string, onPage?: string]> = [
  ['headings', '# One\n\n## Two **b**\n\n###### Six', 'One Two b Six'],
  ['lines of a paragraph', 'one\ntwo  \nthree\\\nfour', 'one two three four'],
  ['marks', '**strong** *emphasis* ~~gone~~ `a < b`', 'strong emphasis gone a < b'],
  ['tildes', 'it is ~86% of the time, the rest\n(~+28%) is ours', 'it is ~86% of the time, the rest (~+28%) is ours'],
  ['characters', 'a &amp; b &lt; c \\* \\{x\\} "q"', 'a & b < c * {x} "q"'],
  ['links', '[site](/a "T") https://y.dev me@x.dev', 'site https://y.dev me@x.dev'],
  ['links by name', '[site][A] and [a]\n\n[a]: /first\n[a]: /second', 'site and a'],
  ['images', 'a ![alt](https://x.dev/a.png) b ![alt][i] c\n\n[i]: https://x.dev/i.png', 'a b c'],
  ['lists', '- a\n- b\n  1. c\n  2. d\n\n- [ ] open\n- [x] done', 'a b c d open done'],
  ['quotes and a rule', '> a\n>\n> > b\n\n---\n\nc', 'a b c'],
  ['code', '```js [a.js]\nconst a = "<b>"\n```', 'const a = "<b>"', 'const a = "<b>" Copy'],
  ['a table', '| a | b |\n| :- | -: |\n| 1 | `x\\|y` |', 'a b 1 x|y'],
  ['a footnote', 'a[^n]\n\n[^n]: the note', 'a1 Footnotes the note ↩', 'an the note ↩'],
  ['a time and a script name', 'At 10:30 run test:e2e on localhost:app[x].', 'At 10:30 run test:e2e on localhost:app[x].'],
  ['a leaf directive nobody knows', '::youtube[A film]\n\nafter', '::youtube[A film] after'],
  ['callouts', ':::tip[Mine]\nin **it**\n:::\n\n::: note\nn\n:::', 'Mine in it Note n'],
  ['a callout with its title in braces', ':::tip{title="Use `by`"}\na\n:::\n\n:::note[b]{title="c"}\nd\n:::', 'Use by a c d'],
  ['the callouts of other tools', ':::caution\na\n:::\n\n:::important[Mine]\nb\n:::', 'Caution a Mine b'],
  ['one callout in another', '::::tip[Out]\nout\n\n:::note[In]\nin\n:::\n::::', 'Out out In in'],
  ['a block nobody knows', 'a\n\n::::success[Done]\nin **it**\n\n:::tip\nb\n:::\n::::\n\nc', 'a Done in it Tip b c'],
  ['a block nobody knows with its title in braces', ':::success{title="Use `by`"}\nin it\n:::', 'Use `by` in it'],
  ['a code group', ':::code-group\n```js [a.js]\na1\n```\n```ts [b.ts]\nb1\n```\n:::', 'a1 b1', 'a.js b.ts a1 Copy b1 Copy'],
  ['details', '::: details[Why?]\nBecause.\n:::\n\nafter', 'Why? Because. after'],
  ['a diagram', ':::mermaid\ngraph TD; A-->B{x}\n:::', 'graph TD; A-->B{x}'],
  ['an import and an export', "import { a } from './a'\n\nexport const b = 1\n\ntext", 'text'],
  ['comments', 'before {/* not for readers */}after\n\n{/* nor this */}\n', 'before after'],
  ['a character written as a string', "a {'<'} b and {4} c", 'a < b and 4 c'],
  ['a table of tags', '<table>\n  <tr><td>a</td><td>b</td></tr>\n  <tr><td>c</td><td>*d*</td></tr>\n</table>', 'a b c d'],
  ['a table in one line', '<table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>', 'a b'],
  ['a list of tags', '<ul>\n  <li>a</li>\n  <li>b</li>\n</ul>\n\n<dl><dt>c</dt><dd>d</dd></dl>', 'a b c d'],
  ['two paragraphs in one line', '<p>a</p><p>b</p>', 'a b'],
  ['details of tags', '<details>\n<summary>a</summary>\n\nb\n\n</details>', 'a b'],
  ['tags in a word', 'H<sub>2</sub>O and <b>b</b>old', 'H2O and bold'],
  ['tags', 'Press <kbd>Esc</kbd> now<br />or later\n\n<div>\n\nin **it**\n\n</div>', 'Press Esc now or later in it'],
]

describe('page and feed show the same words', () => {
  it.each(SAMPLES)('%s', async (_, md, text, onPage = text) => {
    expect(words(feed(md))).toBe(text)
    expect(words(await page(md))).toBe(onPage)
  })

  it('the samples hold every node that a page can write', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../pipeline/emit-jsx.ts'), 'utf8')
    const written = new Set([...source.matchAll(/^ {4}case '(\w+)':/gm)].map((m) => m[1]!))
    const seen = new Set<string>()
    for (const [, md] of SAMPLES) {
      const read = grammar(true)
      visit(read.runSync(read.parse(normalizeDirectiveFences(md))) as Root, (node) => void seen.add((node as Nodes).type))
    }

    expect(written.size).toBeGreaterThan(20)
    // Raw HTML is a component or a tag for our grammar.
    expect([...written].filter((type) => !seen.has(type))).toEqual(['html'])
  })
})

describe('a number with a tilde before it', () => {
  it('strikes nothing out between two of them, on the page and in the feed', async () => {
    const md = 'The layout is ~86% of the time, and the rest\nis a small cost (~+28%) of ours. ~~Old.~~'

    for (const html of [await page(md), feed(md)]) {
      expect(html.match(/<del>/g)).toHaveLength(1)
      expect(html).toContain('<del>Old.</del>')
    }
  })
})

describe('a link and an image by name', () => {
  it('have the address of the first definition of the name', async () => {
    const md = '[site][A] ![pic][i]\n\n[a]: /first "T"\n[a]: /second\n[i]: https://x.dev/i.png'

    expect(await page(md)).toMatch(/<a href="\/first"[^>]*>site<\/a>/)
    expect(await page(md)).toMatch(/<img [^>]*src="https:\/\/x\.dev\/i\.png"/)
    expect(feed(md)).toMatch(/<a href="https:\/\/x\.dev\/first"[^>]*>site<\/a>/)
    expect(feed(md)).toMatch(/<img [^>]*src="https:\/\/x\.dev\/i\.png"/)
  })
})

describe('a tag in the text', () => {
  it('stays, with the attributes that need no site', () => {
    expect(feed('<ul class="x" onClick={go}>\n  <li style="color:red">a</li>\n  <li>b</li>\n</ul>')).toBe(
      '<ul><li>a</li><li>b</li></ul>',
    )
    expect(feed('a <a href="/x" title="T" class="y">link</a> <img src="/i.png" alt="pic" width={20} />')).toBe(
      '<p>a <a href="https://x.dev/x" title="T">link</a> <img src="https://x.dev/i.png" alt="pic" width="20"></p>',
    )
  })

  it('that a reader of feeds does not know is what is inside it', () => {
    expect(feed('<Badge>new</Badge><Badge>beta</Badge> and <button>go</button>')).toBe('<p>new beta and go</p>')
    expect(feed('<Card>\na\n</Card>\n<Card>{"b"}</Card>')).toBe('<p>a</p>\n<div>b</div>')
  })
})

describe('an address in the feed', () => {
  it.each([
    ['https://y.dev/a?b', 'https://y.dev/a?b'],
    ['http://y.dev/', 'http://y.dev/'],
    ['mailto:me@x.dev', 'mailto:me@x.dev'],
    ['tel:+420123', 'tel:+420123'],
    ['/a', 'https://x.dev/a'],
    ['b', 'https://x.dev/b'],
    ['#c', 'https://x.dev/post#c'],
    ['//y.dev/a', 'https://y.dev/a'],
  ])('%s', (address, inFeed) => {
    expect(feed(`[t](${address})`)).toBe(`<p><a href="${inFeed}">t</a></p>`)
    expect(feed(`<a href="${address}">t</a>`)).toContain(`<a href="${inFeed}">t</a>`)
  })

  it('is one of these or of the site, any other is left out with its text kept', () => {
    for (const address of ['ftp://y.dev/a', 'data:text/plain,a', 'javascript:a', 'vscode://file/a']) {
      expect(feed(`[t](<${address}>)`), address).toBe('<p><a>t</a></p>')
      expect(feed(`<a href={${JSON.stringify(address)}}>t</a> b`), address).toBe('<p><a>t</a> b</p>')
      expect(feed(`![t](<${address}>)`), address).toBe('<p><img alt="t"></p>')
    }
    // as a browser reads it, without the space and the tab
    expect(feed('<a href={" java\\tscript:a"}>t</a> b')).toBe('<p><a>t</a> b</p>')
  })
})

describe('what only the page can show', () => {
  it('a formula and a diagram are their source', () => {
    expect(feed(':::math\n\\frac{a}{b}\n:::')).toBe('<pre><code class="language-math">\\frac{a}{b}</code></pre>')
    expect(feed('::: mermaid\ngraph TD; A-->B{x}\n:::')).toBe(
      '<pre><code class="language-mermaid">graph TD; A-->B{x}</code></pre>',
    )
  })

  it('a component is what is written inside it', () => {
    expect(feed('<Box size={2}>\n\ninside *it*\n\n</Box>\n\n<Example file="./a" />\n')).toBe('<p>inside <em>it</em></p>')
  })

  it('an expression of the page is left out', () => {
    expect(feed('Hi {props.name}!')).toBe('<p>Hi !</p>')
  })

  it('a script and a style are left out with their text', () => {
    expect(feed('<script>x()</script>\n\n<style>a</style>\n\nafter')).toBe('<p>after</p>')
  })
})
