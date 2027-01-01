#!/usr/bin/env bun
/**
 * Gate: no docs page may silently DROP content when it is rendered.
 *
 * `@pyreon/zero-content`'s markdown compiler already reports this: a warning
 * for an unhandled mdast node, and the names of blocks it does not know, which
 * lose their look and their title. Nothing read them.
 *
 * That is not hypothetical. On the commit that added this gate, ELEVEN of 207
 * pages were dropping text, and the warnings had been printing on every docs
 * build the whole time:
 *
 *   - `architecture-and-prior-art.md` lost three lines of the methodological
 *     caveat on the benchmark page, because two `~`-as-approximately figures
 *     paired into a GFM strikethrough spanning them.
 *   - Nine pages lost words to `remark-directive` claiming `:word` in prose —
 *     `display:none` lost `none`, `map 1:1 to every target` lost a `1`.
 *   - `zero.md` lost a SECURITY caveat (`lan: true` exposes your dev server)
 *     to a `:::caution` block, a callout name this pipeline did not have.
 *
 * A warning nobody reads is not a gate. This is the gate.
 *
 * It also reports an inline code span that shows an escape instead of the
 * character. Markdown does not decode entities in code, so `` `&#123;...props}` ``
 * reaches the reader as those exact letters. Write `{` and `<` as they are:
 * the pipeline escapes them.
 *
 * Runs in `validate-fast` — it compiles markdown only, no bundler, no browser.
 */
import { readFileSync, globSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileMarkdown } from '../packages/zero/zero-content/src/pipeline/parse'
import { unknownBlockWarning } from '../packages/zero/zero-content/src/pipeline/remark-plugins/callout'

/** A warning that means text the author wrote is absent from the output. */
export function isContentDropWarning(warning: string): boolean {
  return (
    warning.includes('content was dropped') ||
    // A directive opener that failed to parse ships as literal `:::name …`
    // text — the author's callout is gone, replaced by syntax. This was
    // outside the gate, so `table.md`'s five `:::caution Title` lines passed.
    warning.includes('did not parse as a')
  )
}

/**
 * The inline code spans of compiled output that show the reader an escaped
 * brace or tag. The emitter writes a plain `{` as `&#123;` and the letters
 * `&#123;` as `&amp;#123;`, so the double escape is what identifies them. An
 * entity that stands for itself (a table of escapes, `a&quot;b`) is fine.
 */
export function escapedCodeSpans(code: string): string[] {
  return [...code.matchAll(/<code>([^<]*)<\/code>/g)]
    .map((m) => m[1]!)
    .filter((span) => /&amp;(?:#12[35];|lt;[A-Za-z/])/.test(span))
    .map((span) => span.replaceAll('&#123;', '{').replaceAll('&#125;', '}').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'))
}

export interface DropFinding {
  file: string
  warnings: string[]
}

/** Each code span with the line it stands in. The same span twice names both lines. */
export function withLines(source: string, spans: readonly string[]): string[] {
  const next = new Map<string, number>()

  return spans.map((span) => {
    const at = source.indexOf('`' + span + '`', next.get(span) ?? 0)
    // A span the page writes differently, such as `\|` in a table, has no line.
    if (at === -1) return span
    next.set(span, at + 1)

    return `line ${source.slice(0, at).split('\n').length}: ${span}`
  })
}

async function main(): Promise<number> {
  // Not `import.meta.dir`, which only Bun has: a test under Node imports this file.
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const docsRoot = join(root, 'docs/src/content/docs')
  const files = globSync(join(docsRoot, '**/*.md')).sort()

  // An empty scan is a BROKEN gate, not a passing one — the docs tree moving
  // must fail loudly rather than silently stop checking anything.
  if (files.length === 0) {
    console.error(`✗ check-docs-content-drops scanned NO pages under ${docsRoot}.`)
    console.error('  The docs tree moved, or the glob is wrong. This is a gate failure, not a pass.')
    return 1
  }

  const findings: DropFinding[] = []
  const escaped: DropFinding[] = []
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const result = await compileMarkdown(source, file)
    const dropped = [...result.warnings.filter(isContentDropWarning), ...result.unknownBlocks.map(unknownBlockWarning)]
    if (dropped.length > 0) findings.push({ file: file.slice(root.length + 1), warnings: dropped })
    const spans = escapedCodeSpans(result.code)
    if (spans.length > 0) {
      escaped.push({ file: file.slice(root.length + 1), warnings: withLines(source, spans) })
    }
  }

  if (escaped.length > 0) {
    console.error(`✗ ${escaped.length} doc page(s) show an escape inside inline code:\n`)
    for (const f of escaped) {
      console.error(`  ${f.file}`)
      for (const w of f.warnings) console.error(`    ${w}`)
    }
    console.error('\n  Markdown does not decode entities in code. Write `{` and `<` as they are.')
    console.error('  To show the reader the escape itself, put it in a code block.')
  }

  if (findings.length > 0) {
    console.error(`✗ ${findings.length} doc page(s) DROP content when rendered:\n`)
    for (const f of findings) {
      console.error(`  ${f.file}`)
      for (const w of f.warnings) console.error(`    ${w}`)
    }
    console.error('\n  Text the author wrote is absent from the built page.')
  }
  if (findings.length + escaped.length > 0) return 1

  console.log(`✓ ${files.length} doc page(s) render without dropping content.`)

  return 0
}

if (import.meta.main) process.exit(await main())
