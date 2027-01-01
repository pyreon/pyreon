/**
 * PR-A audit regression specs for `remarkCallout` diagnostics:
 *
 *   C9 — `:::tip` opened without a closing `:::` line silently
 *        ate the rest of the file. Heuristic + warning.
 *   H6 — `:::warn` (typo of `:::warning`) silently rendered as
 *        raw text. Levenshtein hint.
 *
 * Locked here so future contributors can refactor the plugin
 * without losing the diagnostics.
 *
 * Bisect-verified: temporarily removing the C9 / H6 branches in
 * `pipeline/remark-plugins/callout.ts` makes the matching specs
 * fail with the documented expected message.
 */
import { describe, expect, it } from 'vitest'
import {
  calloutEditDistance,
  looksUnclosed,
  suggestCalloutType,
  unknownBlockWarning,
} from '../pipeline/remark-plugins/callout'
import { compileMarkdown } from '../pipeline/parse'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkDirective from 'remark-directive'

describe('PR-A H6 — unknown directive name with Levenshtein hint', () => {
  it('suggests `warning` for `:::warn`', () => {
    expect(suggestCalloutType('warn')).toBe('warning')
  })

  it('suggests `note` for `:::not` (edit distance 1)', () => {
    expect(suggestCalloutType('not')).toBe('note')
  })

  it('returns null for completely unrelated names (no noise)', () => {
    expect(suggestCalloutType('foobarbaz')).toBeNull()
    expect(suggestCalloutType('qux')).toBeNull()
  })

  it('Levenshtein distance helper is correct on canonical inputs', () => {
    expect(calloutEditDistance('warn', 'warning')).toBe(3)
    expect(calloutEditDistance('not', 'note')).toBe(1)
    expect(calloutEditDistance('', 'tip')).toBe(3)
    expect(calloutEditDistance('tip', 'tip')).toBe(0)
  })

  it('compileMarkdown names an unknown block once and shows what is inside it', async () => {
    const md = ':::warn\nbody\n:::\n\n:::warn\n:::success\nmore\n:::\n:::\n'
    const result = await compileMarkdown(md, '/abs/p/src/content/docs/x.md', {
      highlight: false,
    })
    expect(result.unknownBlocks).toEqual(['warn', 'success'])
    expect(result.warnings).toEqual([])
    expect(result.code).toContain('<div><p>body</p></div>')
    expect(result.code).toContain('<p>more</p>')
    expect(result.code).not.toContain('unhandled')
  })

  it('the build says which name is meant, or which there are', () => {
    expect(unknownBlockWarning('warn')).toContain('Did you mean `:::warning`?')
    expect(unknownBlockWarning('success')).toContain('Callouts are: tip, warning, note, danger, info, caution, important.')
  })

  it('compileMarkdown stays silent for the canonical types', async () => {
    const md = ':::tip\nhello\n:::\n\n:::warning\nho\n:::\n'
    const result = await compileMarkdown(md, '/abs/p/src/content/docs/x.md', {
      highlight: false,
    })
    expect(result.warnings).toEqual([])
  })

  it('compileMarkdown stays silent for `:::code-group` (other plugin owns it)', async () => {
    const md = ':::code-group\n```bash [npm]\nnpm i\n```\n:::\n'
    const result = await compileMarkdown(md, '/abs/p/src/content/docs/x.md', {
      highlight: false,
    })
    expect(result.warnings).toEqual([])
  })
})

describe('PR-A C9 — unclosed-fence heuristic', () => {
  // Quick mdast factory — parse a markdown snippet with the
  // remark-directive plugin so we can drive `looksUnclosed` directly.
  function parseDirective(md: string) {
    const tree = unified().use(remarkParse).use(remarkDirective).parse(md) as any
    // Run the transformers so the directive nodes materialise.
    const walked = unified().use(remarkDirective).runSync(tree) as any
    // Find the first containerDirective node.
    function findContainer(n: any): any {
      if (n.type === 'containerDirective') return n
      if (!n.children) return null
      for (const c of n.children) {
        const found = findContainer(c)
        if (found) return found
      }

      return null
    }

    return findContainer(walked)
  }

  it('fires when a callout body extends to near the file end with many headings', () => {
    // 60-line file; directive at line 1; never closed.
    let md = ':::tip\n'
    for (let i = 0; i < 30; i++) {
      md += `## Heading ${i}\n\nBody for ${i}\n\n`
    }
    // No closing `:::`. Parse drives remark-directive to swallow it all
    // into one ContainerDirective.
    const directive = parseDirective(md)
    expect(directive).not.toBeNull()
    expect(looksUnclosed(directive, md.split('\n').length)).toBe(true)
  })

  it('does NOT fire on a properly closed short callout', () => {
    const md = ':::tip\nshort body\n:::\n\n\n\n\n\nrest of doc\nlines here\nmore\n'
    const directive = parseDirective(md)
    expect(directive).not.toBeNull()
    // Body is small, end is not near the file end (lots of trailing
    // lines), so heuristic stays quiet.
    expect(looksUnclosed(directive, md.split('\n').length)).toBe(false)
  })

  it('compileMarkdown surfaces the unclosed warning end-to-end', async () => {
    let md = ':::tip\n'
    for (let i = 0; i < 30; i++) md += `## H${i}\n\nbody ${i}\n\n`
    const result = await compileMarkdown(md, '/abs/p/src/content/docs/x.md', {
      highlight: false,
    })
    const unclosed = result.warnings.find((w) => w.includes('unclosed'))
    expect(unclosed).toBeDefined()
    expect(unclosed!).toContain('Suspected unclosed `:::tip`')
  })
})

describe('PR-A H5 — path label in error messages', () => {
  it('compileMarkdown still emits its compile errors with a recognisable file label', async () => {
    // We deliberately can't drive the Vite plugin's `reportPath` from
    // unit tests (it requires a configResolved call). Instead, this
    // spec locks the shape of the path string the Vite layer renders
    // — `reportPath` returns a leading `./` path WHEN root is set,
    // falling back to the legacy `shortId` suffix otherwise.
    const { _setResolvedRootForPaths, reportPath } = await import('../internal-server')
    try {
      _setResolvedRootForPaths('/abs/project')
      expect(reportPath('/abs/project/packages/foo/src/content/docs/zero.md')).toBe(
        './packages/foo/src/content/docs/zero.md',
      )
      // Path that isn't under root → falls back to the `/src/`-suffix trim
      // (no `/src/` here, so the id comes back whole).
      expect(reportPath('/elsewhere/file.md')).toBe('/elsewhere/file.md')
    } finally {
      // Reset the module-level cache so other test suites stay isolated.
      _setResolvedRootForPaths(null)
    }
  })

  it('reportPath without root captured uses shortId fallback', async () => {
    const { _setResolvedRootForPaths, reportPath } = await import('../internal-server')
    _setResolvedRootForPaths(null)
    expect(reportPath('/abs/p/src/content/docs/zero.md')).toBe('src/content/docs/zero.md')
  })

  it('reportPath normalises Windows-style paths against a Unix root', async () => {
    const { _setResolvedRootForPaths, reportPath } = await import('../internal-server')
    try {
      _setResolvedRootForPaths('/abs/project')
      expect(
        reportPath('/abs/project/packages\\foo\\src\\content\\docs\\zero.md'),
      ).toBe('./packages/foo/src/content/docs/zero.md')
    } finally {
      _setResolvedRootForPaths(null)
    }
  })
})

describe('raw-leak diagnostic — bare text after a callout name', () => {
  // `:::warning bare text` is NOT valid remark-directive syntax: the opener is
  // rejected and the whole line ships to the page as literal `:::warning …`
  // text. It produced ZERO diagnostics before this fix (73 instances leaked
  // across the docs). The rejected opener lands as a paragraph starting with
  // `:::type`, which the plugin scans for.
  async function warns(md: string): Promise<string[]> {
    const result = await compileMarkdown(md, '/abs/x.md', { highlight: false })
    return result.warnings
  }

  it('fires when a known type is followed by bare text', async () => {
    const ws = await warns(':::warning bare title\nbody\n:::')
    expect(ws.some((w) => w.includes('did not parse as a callout'))).toBe(true)
  })

  it('fires for the inline-code shape too', async () => {
    const ws = await warns(':::note `editor.json` is a writable signal\nbody\n:::')
    expect(ws.some((w) => w.includes('did not parse as a callout'))).toBe(true)
  })

  it('does NOT fire on the valid `[label]` form', async () => {
    const ws = await warns(':::warning[Peer dependencies]\nbody\n:::')
    expect(ws.some((w) => w.includes('did not parse'))).toBe(false)
  })

  it('does NOT fire on the valid `{title=…}` form', async () => {
    const ws = await warns(':::warning{title="Peer dependencies"}\nbody\n:::')
    expect(ws.some((w) => w.includes('did not parse'))).toBe(false)
  })

  it('does NOT fire on a `:::` sample INSIDE a fenced code block', async () => {
    // A docs page teaching callout syntax shows `:::warning …` inside ```` ```md ````.
    // That is a `code` node, never a paragraph — it must not be flagged.
    const ws = await warns('```md\n:::warning bare text\n```\n')
    expect(ws.some((w) => w.includes('did not parse'))).toBe(false)
  })

  it('the warning names the exact fix (both accepted forms)', async () => {
    const ws = await warns(':::tip do the thing\nbody\n:::')
    const w = ws.find((x) => x.includes('did not parse'))
    expect(w).toBeDefined()
    expect(w).toContain(':::tip[Title]')
    expect(w).toContain('{title="Title"}')
  })

  // An UNKNOWN name with bare text never becomes a directive, so it is not
  // in `unknownBlocks`: this warning is the only one.
  it('fires for an UNKNOWN name followed by bare text, suggesting the closest type', async () => {
    const ws = await warns(':::success Some title\nbody\n:::')
    const w = ws.find((x) => x.includes('did not parse'))
    expect(w).toBeDefined()
    expect(w).toContain('`:::success`')
    expect(w).toContain('not a callout type')
  })

  it('fires for `:::details Label` and `:::math inline`, naming the real syntax', async () => {
    const d = (await warns(':::details Click\nbody\n:::')).find((x) => x.includes('did not parse'))
    expect(d).toContain(':::details[Summary]')
    const m = (await warns(':::math inline\na^2\n:::')).find((x) => x.includes('did not parse'))
    expect(m).toContain(':::math{inline}')
  })
})

it('does NOT fire on prose that OPENS with the syntax in inline code', async () => {
  const result = await compileMarkdown('`:::math{inline}` renders inline.\n', '/abs/x.md', { highlight: false })
  expect(result.warnings.some((w) => w.includes('did not parse'))).toBe(false)
})

describe('directives owned by other plugins are not "unknown callouts"', () => {
  it.each([
    [':::math\nE = mc^2\n:::\n'],
    [':::math{inline}\na^2\n:::\n'],
    [':::mermaid\ngraph TD\n  A --> B\n:::\n'],
    [':::details[Click to expand]\nHidden body.\n:::\n'],
  ])('%s compiles with no warnings', async (md) => {
    const result = await compileMarkdown(md, '/abs/x.md', { highlight: false })
    expect(result.warnings).toEqual([])
  })
})
