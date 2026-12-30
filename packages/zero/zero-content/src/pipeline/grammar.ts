import remarkDirective from 'remark-directive'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMdx from 'remark-mdx'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { remarkReferences } from './remark-plugins/references'

/**
 * How a Markdown text is read. A page and the body of a feed item are read with
 * the same grammar, so both show the same text.
 */
export function grammar(mdx: boolean) {
  const base = unified()
    .use(remarkParse)
    .use(remarkFrontmatter, ['yaml'])
    // `singleTilde: false` — GFM's default treats a SINGLE `~x~` as
    // strikethrough, which collides with `~` meaning "approximately". Two
    // such uses in one paragraph pair up and strike everything between them,
    // across line breaks. On this repo's own benchmark prose, `layout is
    // ~86% of that op … a small JS-only Pyreon cost (~+28%)` struck out the
    // three lines between the two figures — the methodological caveat, which
    // is exactly the content those pages exist to carry. 32 doc pages have a
    // line with two or more single tildes.
    //
    // Nobody writing `~2.6×` means strikethrough, and `~~text~~` still works,
    // so the option costs nothing and removes a whole class of silent damage.
    .use(remarkGfm, { singleTilde: false })
    .use(remarkDirective)
    .use(remarkReferences)

  return mdx ? base.use(remarkMdx) : base
}

/**
 * VitePress / Starlight / Docusaurus directive syntax tolerates `::: name`
 * (one or more spaces between the fence and the directive name);
 * remark-directive only accepts `:::name`. Pyreon docs authored before the
 * cutover used the space-form, and downstream consumers may still author in
 * it. We normalize before parsing — strip the space(s) so remark sees the
 * canonical form and the callout / codegroup / details plugins can fire.
 * Without this, `::: code-group` rendered as literal paragraph text in every
 * page that used it.
 *
 * The regex is anchored at line start (`m` flag), allows leading whitespace,
 * requires `:::` followed by at least one space and a valid identifier
 * (lowercase letter then alphanum/dash). The identifier rule is conservative
 * so we don't accidentally rewrite a code line that happens to start with
 * `::: ` in prose.
 *
 * Neither run crosses a line end. After the fence, `\s+` made a new directive of a
 * closing `:::` and a paragraph below it that starts in lower case.
 *
 * The leading run is `[^\S\n\r\u2028\u2029]*`, not `\s*`: under `m`,
 * `^\s*` restarted at every line start and swept all following blank lines,
 * quadratic in the newline count (1e5 blank lines took seconds). The output is
 * identical — a match that began on an earlier blank line only re-emitted
 * those lines through `$1`.
 *
 * @internal exported for testing
 */
export function normalizeDirectiveFences(body: string): string {
  return body.replace(/^([^\S\n\r\u2028\u2029]*):::[^\S\n\r\u2028\u2029]+([a-z][a-z0-9-]*)/gm, '$1:::$2')
}
