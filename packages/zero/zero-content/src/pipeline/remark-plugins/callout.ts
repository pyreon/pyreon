import { visit } from '../visit'
import type { Root } from 'mdast'
import type { ContainerDirective } from 'mdast-util-directive'
import type { MdxJsxFlowElement } from 'mdast-util-mdx-jsx'
import { takeDirectiveLabel } from './math-mermaid-details'

// ─── pyreon-remark-callout ────────────────────────────────────────────────
//
// Transforms `:::tip` / `:::warning` / `:::note` / `:::danger` /
// `:::info` container directives into `<Callout type="...">` JSX.
//
// Input (remark-directive parses `:::` into a ContainerDirective node):
//
//   :::tip
//   This is the tip body.
//   :::
//
// Output: a `mdxJsxFlowElement` for `<Callout>` that holds the body, as
// `:::details` gives. The body stays inside its own node, so what stands
// around the callout (a tight list item, for one) never applies to it.

type CalloutType = 'tip' | 'warning' | 'note' | 'danger' | 'info'

const VALID_TYPES = new Set<CalloutType>(['tip', 'warning', 'note', 'danger', 'info'])
const VALID_TYPES_LIST: CalloutType[] = ['tip', 'warning', 'note', 'danger', 'info']

/**
 * Names that a text brings along from another tool, with the type that looks like them: `caution` from Docusaurus,
 * Starlight and GitHub, `important` from GitHub and VuePress. The title is the name.
 */
const OTHER_NAMES: ReadonlyMap<string, CalloutType> = new Map([['caution', 'warning'], ['important', 'info']])

const NAMES = [...VALID_TYPES_LIST, ...OTHER_NAMES.keys()]

/**
 * Whether a directive name maps to a callout type. Exported for the
 * codegroup plugin which needs to distinguish callout containers from
 * its own.
 *
 * @internal
 */
export function isCalloutType(name: string): name is CalloutType {
  return VALID_TYPES.has(name as CalloutType)
}

/**
 * Container-directive names owned by OTHER plugins in this pipeline
 * (`codegroup.ts`, `math-mermaid-details.ts`). They are valid, so the
 * callout pass must not report them as unknown.
 */
const OTHER_PLUGIN_DIRECTIVES = new Set(['code-group', 'math', 'mermaid', 'details'])

/**
 * Optional collector for diagnostics surfaced during the callout pass.
 * The Vite plugin passes one in and pipes every message through
 * `this.warn(...)` so authors see actionable feedback (unknown name
 * with a "did you mean…?" hint; an unclosed `:::` fence heuristic).
 * Pre-fix (PR-A audit C9 + H6) both shapes failed silently.
 *
 * @internal
 */
export interface CalloutWarnings {
  push(message: string): void
}

interface RemarkCalloutOptions {
  /** Source markdown text — used by the unclosed-fence heuristic. */
  source?: string
  /** Diagnostics collector. */
  warnings?: CalloutWarnings
  /** Gets the name of every block that is neither a callout nor one of our other blocks. */
  onUnknown?: (name: string) => void
}

import { levenshtein } from '../../_shared/levenshtein'

/**
 * Levenshtein edit distance — case-sensitive variant for callout-name
 * typos (`:::warn` → `:::warning`). Thin re-export over the shared
 * `_shared/levenshtein` primitive so the validator + this plugin
 * share the same DP implementation; the case-sensitivity choice
 * stays explicit at the call site.
 *
 * @internal exported for testing
 */
export function calloutEditDistance(a: string, b: string): number {
  return levenshtein(a, b)
}

/**
 * Find the closest known callout type for a typo (`warn` →
 * `warning`). Returns `null` when no candidate is within edit
 * distance 3 — `warn` → `warning` is exactly 3 (insertions of
 * `i`, `n`, `g`) which is the prototypical typo we want to catch;
 * anything further turns into noise (`foobarbaz` to every known
 * type is ≥ 7).
 *
 * @internal exported for testing
 */
export function suggestCalloutType(name: string): string | null {
  let best = { name: '', dist: Infinity }
  for (const t of NAMES) {
    const d = calloutEditDistance(name, t)
    if (d < best.dist) best = { name: t, dist: d }
  }
  // Accept either:
  //   - small absolute distance for short inputs (≤ 2), OR
  //   - ratio-bound for longer inputs (distance < 50% of longer string).
  //
  // The ratio bound is the key: `warn` (4) → `warning` (7) has distance
  // 3 / 7 ≈ 0.43, suggested. `qux` (3) → `tip` (3) has distance 3 / 3
  // = 1.0, NOT suggested. `foobarbaz` (9) → anything ≥ 6, NOT suggested.
  // A name from another tool only gets the first: `section` is no slip of `caution`.
  const longer = Math.max(name.length, best.name.length)

  return best.dist <= 2 || (isCalloutType(best.name) && best.dist / longer < 0.5) ? best.name : null
}

/**
 * Heuristic: when a callout's body spans many headings AND extends
 * near the file end, it's likely an unclosed `:::` fence — remark-
 * directive silently consumed every subsequent line into the
 * directive's `children`. Pre-fix (PR-A audit C9) the foot-gun ate
 * the rest of the file with no signal; now we warn.
 *
 * Thresholds (tunable):
 *   - body spans ≥ 2 headings — a real callout almost never does
 *   - OR child count ≥ 30 — wildly more than a typical callout
 *   - AND the directive's end line is within 3 of the source end
 *
 * Either signal alone is too noisy; the AND-of-both is the
 * conservative trigger we ship.
 *
 * @internal exported for testing
 */
export function looksUnclosed(
  directive: ContainerDirective,
  sourceLineCount: number,
): boolean {
  const endLine = directive.position?.end?.line ?? 0
  const nearEnd = sourceLineCount - endLine <= 3
  if (!nearEnd) return false
  const children = directive.children ?? []
  let headingCount = 0
  for (const c of children) if ((c as { type: string }).type === 'heading') headingCount++

  return headingCount >= 2 || children.length >= 30
}

/**
 * What a block says when it is a callout: its type and its title. The title is the `{title="…"}` attribute, else the
 * `[label]`, else the name another tool gave it; without one the type has its own. The label leaves the body in any case,
 * or it would stand there a second time. The title of an unknown block goes into its body.
 */
export function calloutOf(directive: ContainerDirective): { type: CalloutType; title: string | undefined } | null {
  const other = OTHER_NAMES.get(directive.name)
  const type = isCalloutType(directive.name) ? directive.name : other
  if (!type) {
    // The block is unknown, its title is text of the page all the same, as a `[label]` is.
    const title = OTHER_PLUGIN_DIRECTIVES.has(directive.name) ? undefined : directive.attributes?.title
    if (title) directive.children.unshift({ type: 'paragraph', children: [{ type: 'text', value: title }] })

    return null
  }
  const label = takeDirectiveLabel(directive)
  const name = other && directive.name[0]!.toUpperCase() + directive.name.slice(1)

  return { type, title: directive.attributes?.title ?? label ?? name }
}

/** Said once for a name in a build: the block shows its content, without a look. */
export function unknownBlockWarning(name: string): string {
  const hint = suggestCalloutType(name)

  return `[Pyreon] zero-content does not know the block \`:::${name}\`, so a page shows only what is inside it. ${
    hint ? `Did you mean \`:::${hint}\`?` : `Callouts are: ${NAMES.join(', ')}.`
  }`
}

export function remarkCallout(options: RemarkCalloutOptions = {}) {
  const sourceLineCount = options.source ? options.source.split('\n').length : 0
  const warnings = options.warnings ?? null

  return (tree: Root) => {
    visit(tree, (node, index, parent) => {
      if (node.type !== 'containerDirective') return
      const directive = node as ContainerDirective
      if (parent == null || index == null) return
      const callout = calloutOf(directive)
      if (!callout) {
        if (!OTHER_PLUGIN_DIRECTIVES.has(directive.name)) options.onUnknown?.(directive.name)

        return
      }

      // (C9) Unclosed-fence heuristic — surface the silent consumption
      // before the rest of the file becomes part of the callout body.
      if (sourceLineCount > 0 && looksUnclosed(directive, sourceLineCount)) {
        if (warnings) {
          warnings.push(
            `[@pyreon/zero-content] Suspected unclosed \`:::${directive.name}\` directive — the body spans ${
              directive.children.length
            } block(s) up to line ${directive.position?.end?.line ?? '?'}. Add a closing \`:::\` line.`,
          )
        }
      }

      const { type, title } = callout
      const element: MdxJsxFlowElement = {
        type: 'mdxJsxFlowElement',
        name: 'Callout',
        attributes: [
          { type: 'mdxJsxAttribute', name: 'type', value: type },
          ...(title ? [{ type: 'mdxJsxAttribute' as const, name: 'title', value: title }] : []),
        ],
        // The directive's own array: the walker goes on into it, so a callout in this one is replaced too.
        children: directive.children,
      }
      parent.children.splice(index, 1, element)

      return index + 1
    })

    // Raw-leak diagnostic. `:::warning bare text` (a directive name followed
    // by bare text rather than `[label]` / `{attrs}` / EOL) is NOT valid
    // remark-directive syntax — the opener is rejected and the whole line
    // ships to the page as the literal string `:::warning bare text`. It
    // produced ZERO diagnostics pre-fix (73 instances leaked across the docs).
    // The rejected opener lands as a PARAGRAPH whose first text child starts
    // with `:::name`, so scanning parsed paragraphs (not the raw source)
    // catches it precisely while skipping fenced code blocks — a ```` ```md ````
    // sample that shows `:::warning …` is a `code` node, never a paragraph,
    // so it is never flagged.
    //
    // The match is on ANY directive name: an unknown name with bare text
    // (`:::success Title`) is rejected before it becomes a directive, so
    // `onUnknown` never gets it. The same holds for `:::details Label` and
    // `:::math inline`.
    if (warnings) {
      visit(tree, 'paragraph', (para) => {
        const first = (para.children as Array<{ type: string; value?: string }>)[0]
        // A TEXT child only — a paragraph opening with inline code (`:::math` in backticks)
        // is prose ABOUT the syntax, not a rejected opener.
        if (!first || first.type !== 'text' || typeof first.value !== 'string') return
        const m = /^:::([A-Za-z][\w-]*)/.exec(first.value)
        if (!m) return
        const name = m[1] as string
        const callout = isCalloutType(name) || OTHER_NAMES.has(name)
        const known = callout || OTHER_PLUGIN_DIRECTIVES.has(name)
        const hint = known ? null : suggestCalloutType(name)
        const target = known ? name : (hint ?? 'warning')
        const fix =
          name === 'math'
            ? '`:::math{inline}` for inline math, or a bare `:::math` line for display math'
            : name === 'details'
              ? '`:::details[Summary]` (the summary must be bracketed)'
              : `\`:::${target}[Title]\` (bracketed) or \`:::${target}{title="Title"}\``
        warnings.push(
          `[@pyreon/zero-content] \`:::${name}\` did not parse as a ${callout || !known ? 'callout' : 'directive'} — use ${fix}. Bare text after the name is not valid directive syntax and ships as literal \`:::${name}…\` text.${known ? '' : ` \`${name}\` is not a callout type either — valid types: ${NAMES.join(', ')}.`}`,
        )
      })
    }
  }
}

