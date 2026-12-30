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

/** The words of a piece of HTML, without its tags. */
const words = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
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
  ['a footnote', 'a[^n]\n\n[^n]: the note', 'a 1 Footnotes the note ↩', 'a n the note ↩'],
  ['a time and a script name', 'At 10:30 run test:e2e on localhost:app[x].', 'At 10:30 run test:e2e on localhost:app[x].'],
  ['a leaf directive nobody knows', '::youtube[A film]\n\nafter', '::youtube[A film] after'],
  ['callouts', ':::tip[Mine]\nin **it**\n:::\n\n::: note\nn\n:::', 'Mine in it n', '★ Mine in it ✎ Note n'],
  ['one callout in another', '::::tip[Out]\nout\n\n:::note[In]\nin\n:::\n::::', 'Out out In in', '★ Out out ✎ In in'],
  ['a code group', ':::code-group\n```js [a.js]\na1\n```\n```ts [b.ts]\nb1\n```\n:::', 'a1 b1', 'a.js b.ts a1 Copy b1 Copy'],
  ['details', '::: details[Why?]\nBecause.\n:::\n\nafter', 'Why? Because. after'],
  ['a diagram', ':::mermaid\ngraph TD; A-->B{x}\n:::', 'graph TD; A-->B{x}'],
  ['an import and an export', "import { a } from './a'\n\nexport const b = 1\n\ntext", 'text'],
  ['comments', 'before {/* not for readers */}after\n\n{/* nor this */}\n', 'before after'],
  ['a character written as a string', "a {'<'} b and {4} c", 'a < b and 4 c'],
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
