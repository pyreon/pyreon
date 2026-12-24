/**
 * Shiki highlighter integration.
 *
 * The highlighter is initialized lazily and shared across the build.
 * These specs verify (a) basic init + dispose, (b) language fallback to
 * `text` for unknown langs, (c) repeat calls share the SAME instance,
 * (d) the markdown pipeline produces `<CodeBlock>` wrappers carrying the
 * Shiki HTML through `dangerouslySetInnerHTML`.
 *
 * Slow tests (Shiki init pulls grammar files from disk) — keep the spec
 * count tight + reuse instances across asserts where possible.
 */
import { afterAll, describe, expect, it, vi } from 'vitest'
import { compileMarkdown } from '../pipeline/parse'
import content from '../plugin'
import {
  _resetHighlighterForTesting,
  getHighlighter,
  highlightCode,
} from '../pipeline/highlighter'

/** Distinct inline token colours in a Shiki HTML string. Plain-text output has one. */
function tokenColours(html: string): Set<string> {
  return new Set([...html.matchAll(/style="color:(#[0-9a-fA-F]{3,8})/g)].map((m) => m[1]!))
}

afterAll(() => {
  // Release the shared instance so test isolation between this file
  // and other suites stays clean.
  _resetHighlighterForTesting()
})

describe('getHighlighter', () => {
  it('returns the same instance on repeat calls with EQUAL opts', async () => {
    _resetHighlighterForTesting()
    const a = await getHighlighter()
    const b = await getHighlighter()
    expect(a).toBe(b)
  })

  it('dedupes concurrent init calls onto the same Promise', async () => {
    _resetHighlighterForTesting()
    // Both calls fire before the first resolves → both must observe the
    // same in-flight promise (covers the `if (_initPromise) return`
    // branch).
    const [a, b] = await Promise.all([getHighlighter(), getHighlighter()])
    expect(a).toBe(b)
  })

  it('_resetHighlighterForTesting is a no-op when no highlighter exists', () => {
    _resetHighlighterForTesting()
    // Second consecutive call hits the `if (_highlighter)` false branch.
    expect(() => _resetHighlighterForTesting()).not.toThrow()
  })

  // PR-A audit C10 — pre-fix, the first call's opts were sticky for the
  // process lifetime. A theme swap in `content.config.ts` (HMR) was
  // ignored until full restart. Now the cache key is `opts`-shaped so
  // a different `themes` map rebuilds.
  it('rebuilds the highlighter when `themes` changes (C10 regression)', async () => {
    _resetHighlighterForTesting()
    const a = await getHighlighter({ themes: { light: 'github-light', dark: 'github-dark' } })
    const b = await getHighlighter({ themes: { light: 'min-light', dark: 'min-dark' } })
    expect(a).not.toBe(b)
    // The previous instance was disposed and is no longer reachable
    // via the module's cache — a third call with the SAME (new) opts
    // returns the second instance.
    const c = await getHighlighter({ themes: { light: 'min-light', dark: 'min-dark' } })
    expect(c).toBe(b)
  })

  it('rebuilds the highlighter when `langs` changes (C10 regression)', async () => {
    _resetHighlighterForTesting()
    const a = await getHighlighter({ langs: ['typescript'] })
    const b = await getHighlighter({ langs: ['typescript', 'rust'] })
    expect(a).not.toBe(b)
  })

  it.each(['starting', 'ready'])('renders pages for two sets of options at once while the first highlighter is %s', async (state) => {
    _resetHighlighterForTesting()
    const older = { themes: { light: 'github-light', dark: 'github-dark' } }
    if (state === 'ready') await getHighlighter(older)
    const pages = await Promise.all([
      highlightCode('const x = 1', 'typescript', older),
      highlightCode('const x = 1', 'typescript', { themes: { light: 'min-light', dark: 'min-dark' } }),
    ])
    expect(pages[0]).toContain('github-light')
    expect(pages[1]).toContain('min-light')
  })

  it('cache key is order-independent across theme map keys', async () => {
    _resetHighlighterForTesting()
    // Both calls describe the SAME (light, dark) theme pair, just
    // with the object keys in different declaration order. The shared
    // instance must NOT rebuild — the JSON-stringify replacer sorts
    // object keys before serialising.
    const a = await getHighlighter({
      themes: { light: 'github-light', dark: 'github-dark' },
    })
    const b = await getHighlighter({
      themes: { dark: 'github-dark', light: 'github-light' } as any,
    })
    expect(a).toBe(b)
  })
})

describe('highlightCode', () => {
  it('emits a Shiki <pre> with shiki class for a known language', async () => {
    const html = await highlightCode('const x = 1', 'typescript')
    expect(html).toContain('<pre')
    expect(html).toContain('shiki')
    // Token-level <span>s carry inline color styles
    expect(html).toContain('<span')
    expect(html).toContain('color:')
  })

  it('falls back to "text" for unknown languages instead of throwing', async () => {
    const html = await highlightCode('lorem ipsum', 'this-language-does-not-exist')
    expect(html).toContain('<pre')
    expect(html).toContain('lorem ipsum')
  })

  it('handles undefined language by treating as text', async () => {
    const html = await highlightCode('x', undefined)
    expect(html).toContain('<pre')
  })

  it('escapes HTML in the input so user code can contain < and >', async () => {
    const html = await highlightCode('<div>hello</div>', 'html')
    // Shiki escapes the angle brackets in its output
    expect(html).not.toContain('<div>hello</div>')
    expect(html).toMatch(/&lt;|<span/)
  })
})

// #4257 — Swift / Kotlin fences rendered as plain text because the default
// language set did not load them, and the fallback to `text` was silent.
describe('fence languages (#4257)', () => {
  it.each([
    ['swift', 'struct Counter: View {\n  @State var count: Int = 0\n  let name = "x"\n}'],
    ['kotlin', 'fun main() {\n  val count: Int = 0\n  println("x $count")\n}'],
    ['kt', 'fun main() {\n  val count: Int = 0\n  println("x $count")\n}'],
  ])('%s is highlighted with coloured tokens and is not reported unknown', async (lang, code) => {
    const onUnknown = vi.fn()
    const html = await highlightCode(code, lang, {}, onUnknown)
    expect(tokenColours(html).size).toBeGreaterThan(2)
    expect(onUnknown).not.toHaveBeenCalled()
  })

  it('reports a language that is not loaded and still renders it as text', async () => {
    const onUnknown = vi.fn()
    const html = await highlightCode('src/generated/', 'gitignore', {}, onUnknown)
    expect(onUnknown).toHaveBeenCalledWith('gitignore')
    expect(html).toContain('<pre')
    expect(html).toContain('src/generated/')
  })

  it.each(['text', 'txt', 'plaintext', '', undefined])(
    'plain-text fence %j is not reported',
    async (lang) => {
      const onUnknown = vi.fn()
      await highlightCode('plain', lang, {}, onUnknown)
      expect(onUnknown).not.toHaveBeenCalled()
    },
  )

  it('user `langs` extend the defaults instead of replacing them', async () => {
    const onUnknown = vi.fn()
    const opts = { langs: ['rust'] }
    const rust = await highlightCode('fn main() { let x: i32 = 1; }', 'rust', opts, onUnknown)
    const tsx = await highlightCode('export const x: number = f("s")', 'tsx', opts, onUnknown)
    expect(onUnknown).not.toHaveBeenCalled()
    expect(tokenColours(rust).size).toBeGreaterThan(2)
    expect(tokenColours(tsx).size).toBeGreaterThan(2)
  })

  it('the content plugin warns once per unknown language per build, with a [Pyreon] fix hint', async () => {
    const plugin = content({ compileJsx: false })
    const transform = plugin.transform as (
      code: string,
      id: string,
    ) => Promise<{ code: string; map: null } | null>
    const warn = vi.fn()
    const md = '```gitignore\ndist/\n```\n\n```text\nplain\n```\n\n```gitignore\nlib/\n```\n'
    const a = await transform.call({ warn } as never, md, '/abs/hl-4257-a.md')
    const b = await transform.call({ warn } as never, `${md}\nmore\n`, '/abs/hl-4257-b.md')
    expect(a!.code).toContain('dist/')
    expect(b!.code).toContain('lib/')
    const langWarnings = warn.mock.calls.map((c) => String(c[0])).filter((w) => w.includes('fence language'))
    expect(langWarnings).toHaveLength(1)
    expect(langWarnings[0]).toMatch(/^\[Pyreon\] Code fence language "gitignore"/)
    expect(langWarnings[0]).toContain('highlighter.langs')
    expect(langWarnings[0]).toContain('hl-4257-a.md')
  })
})

describe('markdown pipeline with highlighter enabled', () => {
  it('wraps highlighted code in <CodeBlock dangerouslySetInnerHTML={{__html: "..."}}>', async () => {
    const md = '```typescript\nconst x = 1\n```'
    const result = await compileMarkdown(md, '/abs/x.md', { highlight: true })
    expect(result.code).toContain('<CodeBlock')
    expect(result.code).toContain('lang={"typescript"}')
    expect(result.code).toContain('dangerouslySetInnerHTML={{ __html: "')
    // Shiki output is inside the string literal
    expect(result.code).toContain('shiki')
  })

  it('still emits CodeBlock with plain <pre><code> payload when highlight: false', async () => {
    // PR-H audit M12 — even with Shiki disabled, code blocks ship
    // through <CodeBlock> so authoring features (filename, copy, line
    // numbers) stay consistent. The payload is plain HTML rather than
    // Shiki's themed output.
    const md = '```typescript\nconst x = 1\n```'
    const result = await compileMarkdown(md, '/abs/x.md', { highlight: false })
    expect(result.code).toContain('<CodeBlock')
    expect(result.code).toContain('lang={"typescript"}')
    expect(result.code).toContain('<pre><code>const x = 1')
  })

  it('escapes special characters in the Shiki HTML to survive the JS string literal', async () => {
    // Shiki emits HTML containing backslashes-in-CSS-vars and quotes;
    // jsStringLiteral must escape both so the generated TSX parses.
    const md = '```ts\nconst x = "hi"\n```'
    const result = await compileMarkdown(md, '/abs/x.md', { highlight: true })
    // The emitted string-literal payload should not contain raw
    // unescaped backslashes (every \ in Shiki output becomes \\).
    // We assert by checking the wrapping is well-formed: the __html
    // value is a double-quoted string that closes correctly.
    expect(result.code).toMatch(/dangerouslySetInnerHTML=\{\{ __html: ".*" \}\} \/>/s)
  })
})
