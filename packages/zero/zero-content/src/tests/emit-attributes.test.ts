// What a component gets from an attribute that Markdown wrote. JSX reads `name="…"` like HTML: `\n` stays two characters, `\"` ends the
// value, `&lt;` becomes `<`. A multi-line diagram, a label in quotes and every LaTeX command were wrong for this reason.
import { describe, expect, it } from 'vitest'
import { compileJsx } from '../pipeline/compile-jsx'
import { compileMarkdown } from '../pipeline/parse'

type Element = { type: unknown; props: Record<string, unknown> }

/** The props of the first element of `type` on a page, from the module that the browser gets. */
async function received(type: string, markdown: string): Promise<Record<string, unknown>> {
  const page = await compileJsx((await compileMarkdown(markdown, '/abs/page.mdx', { highlight: false })).code, '/abs/page.mdx')
  const found: Element[] = []
  const h = (at: unknown, props: Record<string, unknown> | null): Element => {
    const element = { type: at, props: props ?? {} }
    found.push(element)

    return element
  }
  const body = page.replace(/^import .*$/gm, '').replace(/^export default function \w+/m, 'return function').replace(/^export /gm, '')
  // oxlint-disable-next-line no-new-func -- runs the module that this test compiled
  ;(new Function('h', 'Fragment', 'Math', 'Mermaid', 'Details', 'Callout', 'Box', body)(h, 'Fragment', 'Math', 'Mermaid', 'Details', 'Callout', 'Box') as () => unknown)()

  return found.find((element) => element.type === type)!.props
}

describe('a component gets the text that stands in the Markdown', () => {
  it.each([
    ['a diagram with several lines', 'Mermaid', ':::mermaid\ngraph TD\n  A --> B\n:::\n', 'graph TD\n  A --> B'],
    ['a label in quotes', 'Mermaid', ':::mermaid\ngraph TD\n  A["In quotes"] --> B\n:::\n', 'graph TD\n  A["In quotes"] --> B'],
    ['a LaTeX command', 'Math', ':::math\n\\frac{a}{b}\n:::\n', '\\frac{a}{b}'],
    ['an entity in a diagram', 'Mermaid', ':::mermaid\ngraph TD; A["a &lt; b"]\n:::\n', 'graph TD; A["a &lt; b"]'],
  ])('%s', async (_name, type, markdown, text) => {
    expect((await received(type, markdown)).children).toBe(text)
  })

  // The text is cut out of the page by position, and the pipeline takes the space out of `::: name` before it reads the positions.
  const spaced = '::: tip\nSmall.\n:::\n\n'
  const blocks = (open: string, close = ':::') => [
    ['Math', `${open}math\n\\frac{a}{b}\n${close}\n`, '\\frac{a}{b}'],
    ['Mermaid', `${open}mermaid\ngraph TD\n  A["In quotes"] --> B\n${close}\n`, 'graph TD\n  A["In quotes"] --> B'],
  ]
  it.each([
    ['with a space', blocks('::: ')],
    ['with spaces and a tab', blocks(':::  \t')],
    ['after one block with a space', blocks(':::').map(([type, text, want]) => [type, spaced + text, want])],
    ['after ten of them', blocks(':::').map(([type, text, want]) => [type, spaced.repeat(10) + text, want])],
    ['with four colons', blocks('::::', '::::')],
  ])('a block %s', async (_name, cases) => {
    for (const [type, markdown, text] of cases) expect((await received(type!, markdown!)).children, type).toBe(text)
  })

  it.each([
    ['a formula', ':::math\n\\frac{a}{b}\n:::\n\nwhere a is x.\n'],
    ['a tip', ':::tip\nSmall.\n:::\n\nthe rest of the page.\n\n## More\n'],
    ['a tip with a space', '::: tip\nSmall.\n:::\nthe next line.\n'],
  ])('a paragraph in lower case after %s stays outside of it', async (_name, markdown) => {
    const { code } = await compileMarkdown(markdown, '/abs/page.md', { highlight: false })
    expect(code).toMatch(/(?:<Math [^>]*\/>|<\/Callout>)<p>(?:where a is x|the rest of the page|the next line)\.<\/p>/)
  })

  it('the title of a callout', async () => {
    expect((await received('Callout', ':::tip[The "why" & more]\nBody.\n:::\n')).title).toBe('The "why" & more')
    expect((await received('Callout', '::: tip{title=\'say "hi"\'}\nBody.\n:::\n')).title).toBe('say "hi"')
  })

  it('an attribute of an element in MDX', async () => {
    const props = await received('Box', String.raw`<Box path="C:\new" quote='say "hi"' entity="a &amp;lt; b" plain="as it is" />`)
    expect(props).toEqual({ path: String.raw`C:\new`, quote: 'say "hi"', entity: 'a &lt; b', plain: 'as it is' })
  })

  it('the label of a details block, the alt of an image and the title of a link', async () => {
    expect((await received('Details', ':::details[The "why" & more]\nBody.\n:::\n')).summary).toBe('The "why" & more')
    expect((await received('img', '![A "big" cat](https://x.test/cat.png)\n')).alt).toBe('A "big" cat')
    expect((await received('a', '[x](https://x.test "Q&A &copy; \\\\ 1")\n')).title).toBe('Q&A © \\ 1')
  })

  it('a value without such a character is written as before', async () => {
    const { code } = await compileMarkdown(':::math\nE = mc^2\n:::\n', '/abs/page.md', { highlight: false })
    expect(code).toContain('<Math children="E = mc^2" />')
  })
})
