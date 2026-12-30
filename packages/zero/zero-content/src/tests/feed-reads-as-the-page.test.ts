// @vitest-environment node
/**
 * The body of a feed item is read with the grammar of the page: the reader of a
 * feed gets the text that a visitor of the page gets.
 */
import { afterAll, describe, expect, it } from 'vitest'
import { markdownToFeedHtml } from '../seo/feed-html'
import { body, pageRenderer } from './helpers/render-page'

const pages = pageRenderer('feed_grammar')

afterAll(pages.cleanUp)

const page = async (md: string) => body((await pages.render(md)).html)
const feed = (md: string) => markdownToFeedHtml(md, 'https://x.dev/post')

/** The words of a piece of HTML, without its tags. */
const words = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:lt|#x3C);/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&(?:quot|#34);/g, '"')
    .replace(/&(?:#39|#x27);/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

describe('page and feed show the same words', () => {
  it.each([
    ['a time and a script name', 'At 10:30 run test:e2e on localhost:app.', 'At 10:30 run test:e2e on localhost:app.'],
    ['a leaf directive nobody knows', '::youtube[A film]\n\nafter', '::youtube[A film] after'],
    ['an import and an export', "import { a } from './a'\n\nexport const b = 1\n\ntext", 'text'],
    ['a comment', 'before {/* not for readers */}after\n\n{/* nor this */}\n', 'before after'],
    ['a character written as a string', "a {'<'} b and {4} c", 'a < b and 4 c'],
    ['a tag in a sentence', 'Press <kbd>Esc</kbd> now', 'Press Esc now'],
    ['a fence with a space', '::: details[Why?]\nBecause.\n:::\n\nafter', 'Why? Because. after'],
  ])('%s', async (_, md, expected) => {
    expect(words(await page(md))).toBe(expected)
    expect(words(feed(md))).toBe(expected)
  })
})

describe('a number with a tilde before it', () => {
  const md = 'The layout is ~86% of the time, and the rest\nis a small cost (~+28%) of ours. ~~Old.~~'

  it('strikes nothing out between two of them, on the page and in the feed', async () => {
    for (const html of [await page(md), feed(md)]) {
      expect(html).toContain('~86% of the time')
      expect(html).toContain('(~+28%) of ours')
      expect(html.match(/<del>/g)).toHaveLength(1)
      expect(html).toContain('<del>Old.</del>')
    }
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
