import { describe, expect, it } from 'vitest'
import { clip, escCell, escFlow, firstSentence } from '../../../../../docs/scripts/_md-safe'

/**
 * `escFlow` makes generated docs safe for the MDX-ish `@pyreon/zero-content`
 * pipeline: flow text is escaped, inline code spans stay raw. A span that
 * quotes backticks needs a longer fence (`` `` a `b` c `` ``); scanning only
 * single backticks escaped such a span's own text (`<For>` rendered as
 * `&lt;For&gt;` inside the code) and could leave the text after it raw.
 */
describe('escFlow', () => {
  it('escapes flow text and leaves single-backtick spans raw', () => {
    expect(escFlow('a <b> {c} `<d> {e}` f:g')).toBe('a &lt;b&gt; &#123;c&#125; `<d> {e}` f&#58;g')
  })

  it('leaves a double-backtick span that quotes backticks raw', () => {
    const src = 'throws a `` [Pyreon] <For> requires a `by` prop `` error; supply `by={item => item.id}`'
    expect(escFlow(src)).toBe(src)
  })

  it('escapes flow text between multi-backtick spans', () => {
    expect(escFlow('`` a`b `` <x> ``` c``d ``` {y}')).toBe('`` a`b `` &lt;x&gt; ``` c``d ``` &#123;y&#125;')
  })

  it('treats an unclosed backtick run as flow text', () => {
    expect(escFlow('`` <x>')).toBe('`` &lt;x&gt;')
  })
})

describe('escCell', () => {
  it('keeps code as written, and escapes the text around it', () => {
    expect(escCell('hosts <WebView> with `<CodeWebView html={doc}>`')).toBe('hosts &lt;WebView&gt; with `<CodeWebView html={doc}>`')
  })

  it('escapes a pipe everywhere, because it ends the cell inside code too', () => {
    expect(escCell('a | b, `{ ok } | { issues }`')).toBe('a \\| b, `{ ok } \\| { issues }`')
  })

  it('writes a text of several lines as one', () => {
    expect(escCell(' two\n  lines ')).toBe('two lines')
  })
})

describe('firstSentence', () => {
  it('ends at the first full stop that is followed by a space', () => {
    expect(firstSentence('Rounds 1.5 up. Then more.')).toBe('Rounds 1.5 up.')
    expect(firstSentence('No full stop')).toBe('No full stop')
    expect(firstSentence('Ends here.')).toBe('Ends here.')
  })

  it('does not end inside a code span, which would leave one backtick', () => {
    expect(firstSentence('Takes `{ hours, minutes, ... }` or a number. Then more.')).toBe('Takes `{ hours, minutes, ... }` or a number.')
    expect(escFlow(clip(firstSentence('Takes `{ hours, minutes, ... }` or a number. Then more.'), 120))).toBe('Takes `{ hours, minutes, ... }` or a number.')
  })
})
