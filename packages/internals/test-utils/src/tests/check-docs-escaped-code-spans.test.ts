// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { escapedCodeSpans, withLines } from '../../../../../scripts/check-docs-content-drops'
import { compileMarkdown } from '../../../../zero/zero-content/src/pipeline/parse'

const spansOf = async (markdown: string) => escapedCodeSpans((await compileMarkdown(markdown, 'page.md')).code)

/** Markdown does not decode entities in code: a span written with `&#123;` shows the reader those letters, not `{`. */
describe('escapedCodeSpans', () => {
  it('reports an escaped brace or tag in inline code, as the reader sees it', async () => {
    expect(await spansOf('Spread `&#123;...props&#125;` and `&lt;head>`.')).toEqual(['&#123;...props&#125;', '&lt;head>'])
    expect(await spansOf('| A |\n| --- |\n| `size=&#123;1&#125;` |')).toEqual(['size=&#123;1&#125;'])
  })

  it('accepts the plain characters, escapes in flow text and fenced code', async () => {
    expect(await spansOf('Spread `{...props}` on `<head>`, a &#123; in text.')).toEqual([])
    expect(await spansOf('```html\n<p>&#123; &lt;b&gt;</p>\n```')).toEqual([])
  })

  it('accepts an entity that stands for itself', async () => {
    expect(await spansOf('`<` becomes `&lt;`, and `title="a&quot;b"` is `() =&gt; x`.')).toEqual([])
  })
})

describe('withLines', () => {
  it('names the line of the code, not of the same text outside code', () => {
    expect(withLines('A &lt;head> in text.\n\nThen `&lt;head>`.', ['&lt;head>'])).toEqual(['line 3: &lt;head>'])
  })

  it('names every line when the same code stands in several', () => {
    expect(withLines('`&lt;b>`\n`&lt;b>`\n', ['&lt;b>', '&lt;b>'])).toEqual(['line 1: &lt;b>', 'line 2: &lt;b>'])
  })

  it('leaves the line out when the page writes the code differently', () => {
    expect(withLines('| `a \\| &lt;b>` |', ['a | &lt;b>'])).toEqual(['a | &lt;b>'])
  })
})
