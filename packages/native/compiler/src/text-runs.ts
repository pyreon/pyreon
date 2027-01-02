// What may stand inside a text element (`<Text>`, `<Heading>`).
//
// A browser lays out any element inside a line of text. SwiftUI and Compose write a text as ONE value: strings, some of
// them with a colour, a size or a weight of their own. `textRuns` gives the children of a text in that form:
//
// - a nested `<Text>` with `color`, `size` or `weight` stays an element: a styled run of the text around it;
// - a nested `<Text>` without them, a fragment and the platform's own escape hatch are transparent: their children join
//   the text; `<Web>` and the other platform's hatch hold nothing;
// - `a ? <Text>x</Text> : 'y'`, the same with `&&`, `||` and `??`, and `<Show>` are a ternary whose two branches are `<Text>`.
//
// Anything else (an image, an icon, a link, a component, a list of elements) has no place in a string: the build stops
// at its line and says what to write.

import { madeElement } from './binding'
import { exprContainsJsx } from './expr-utils'
import { classifyFallback } from './jsx-slot-attrs'
import { normalizeNumericAlias, unwrapOptionalType } from './infer-type'
import { escapeHatchesNotEmitted } from './refusals'
import { thrownIn } from './source-location'
import type { AttrIR, ChildIR, ExprIR, TypeIR } from './types'

type ElementIR = Extract<ExprIR, { kind: 'jsx-element' }>

/** What an emitter knows about an expression among the children. */
export interface TextRunsContext {
  readonly target: 'swift' | 'kotlin'
  /** The value a child gives: an accessor called, parentheses left in place. */
  readonly read: (child: ExprIR) => ExprIR
  readonly typeOf: (expr: ExprIR) => TypeIR
}

/** The props that a run of a text can have. Every other one belongs to the text as a whole. */
const RUN_PROPS: ReadonlySet<string> = new Set(['color', 'size', 'weight'])

/** What is for the page alone. iOS and Android leave it out of a text of its own too. */
const isForThePage = (name: string): boolean => ['class', 'id', 'key', 'lang', 'title'].includes(name) || (/^(?:aria|data)-/.test(name) && name !== 'data-testid')

const ESCAPE_HATCHES: ReadonlySet<string> = new Set(['Web', 'NativeIOS', 'NativeAndroid'])

/** What to write in the place of an element that a text cannot hold, by its tag. */
const INSTEAD: Readonly<Record<string, string>> = {
  Link: 'A link in the middle of a sentence has no form there yet, and an `<Inline>` does not wrap like a text: give the `<Link>` a line of its own in a `<Stack>`, or put it beside a short text in an `<Inline>`.',
  Inline: 'Write what it holds into the text itself.',
  For: 'Write the words as one text: `{items().map((item) => item.name).join(\', \')}`.',
  b: 'Write `<Text weight="bold">`.',
  strong: 'Write `<Text weight="bold">`.',
  span: 'Write `<Text>`.',
  br: 'Write two `<Text>` in a `<Stack>`.',
}

const CHOICE = 'Write it as a choice: `{user() ? <Text>{user()?.name}</Text> : null}`.'

const textOf = (attrs: AttrIR[], children: ChildIR[]): ElementIR => madeElement('Text', attrs, children)

const child = (expr: ExprIR): ChildIR => ({ kind: 'expr', expr })

const isNothing = (e: ExprIR): boolean => (e.kind === 'literal' && (e.value === null || typeof e.value === 'boolean')) || (e.kind === 'identifier' && e.name === 'undefined')

const unwrapped = (e: ExprIR): ExprIR => (e.kind === 'paren' ? unwrapped(e.inner) : e)

/** The children of a text element as its runs, or undefined when no element stands among them. */
export function textRuns(children: readonly ChildIR[], ctx: TextRunsContext): ChildIR[] | undefined {
  return children.some((c) => c.kind === 'expr' && exprContainsJsx(c.expr)) ? children.flatMap((c) => (c.kind === 'text' ? [c] : runsOf(c.expr, ctx))) : undefined
}

/** `runs` in groups that are written as one string each, and the elements and choices between them. */
export function groupRuns(runs: readonly ChildIR[]): (ChildIR[] | ExprIR)[] {
  const out: (ChildIR[] | ExprIR)[] = []
  for (const run of runs) {
    if (run.kind === 'expr' && exprContainsJsx(run.expr)) out.push(run.expr)
    else {
      const last = out.at(-1)
      if (Array.isArray(last)) last.push(run)
      else out.push([run])
    }
  }

  return out
}

function runsOf(written: ExprIR, ctx: TextRunsContext): ChildIR[] {
  const plain = unwrapped(written)
  if (plain.kind === 'literal' && typeof plain.value === 'string') return [{ kind: 'text', value: plain.value }]
  if (!exprContainsJsx(written)) return isNothing(plain) ? [] : [child(written)]
  const e = unwrapped(ctx.read(written))
  const all = (children: readonly ChildIR[]): ChildIR[] => children.flatMap((c) => (c.kind === 'text' ? [c] : runsOf(c.expr, ctx)))
  const choice = (cond: ExprIR, then: ChildIR[], otherwise: ChildIR[]): ChildIR[] =>
    then.length + otherwise.length === 0 ? [] : [child({ kind: 'ternary', cond, then: textOf([], then), otherwise: textOf([], otherwise) })]
  switch (e.kind) {
    case 'jsx-fragment':
      return all(e.children)
    case 'ternary':
      return choice(e.cond, runsOf(e.then, ctx), runsOf(e.otherwise, ctx))
    case 'logical': {
      if (exprContainsJsx(e.left)) break
      // The web shows the left side unless it is `true` or `false`, and the 0 of `count() && <Text>…</Text>` too.
      const kind = normalizeNumericAlias(unwrapOptionalType(ctx.typeOf(e.left))).kind
      const left = kind === 'boolean' ? [] : [child(e.left)]
      if (e.op === '||') return choice(e.left, left, runsOf(e.right, ctx))
      if (e.op === '??') return choice({ kind: 'comparison', op: '==', left: grouped(e.left), right: { kind: 'literal', value: null } }, runsOf(e.right, ctx), left)

      return choice(e.left, runsOf(e.right, ctx), kind === 'number' ? left : [])
    }
    case 'jsx-element':
      return elementRuns(e, ctx, all, choice)
  }
  if (e.kind === 'call' || e.kind === 'array') throw refused(e, 'A list of elements, or an element inside a call,', INSTEAD.For!)
  throw refused(e, 'An element that a function or an operator gives', CHOICE)
}

const grouped = (e: ExprIR): ExprIR => (e.kind === 'ternary' || e.kind === 'logical' ? { kind: 'paren', inner: e } : e)

function elementRuns(e: ElementIR, ctx: TextRunsContext, all: (children: readonly ChildIR[]) => ChildIR[], choice: (cond: ExprIR, then: ChildIR[], otherwise: ChildIR[]) => ChildIR[]): ChildIR[] {
  if (ESCAPE_HATCHES.has(e.tag)) return escapeHatchesNotEmitted(ctx.target).has(e.tag) ? [] : all(e.children)
  if (e.tag === 'Text') {
    const attrs = e.attrs.filter((a) => a.kind !== 'attr' || !isForThePage(a.name))
    const other = attrs.find((a) => a.kind !== 'attr' || !RUN_PROPS.has(a.name))
    if (other !== undefined) {
      const name = 'name' in other ? `\`${other.kind === 'event' ? `on${other.name[0]!.toUpperCase()}${other.name.slice(1)}` : other.name}\`` : 'A spread'
      throw refused(e, `${name} on a \`<Text>\``, 'There it is a part of the text around it, and has only `color`, `size` and `weight`. Give the prop to the text around it.')
    }
    const inner = all(e.children)

    return attrs.length === 0 || inner.length === 0 ? inner : [child(textOf(attrs, inner))]
  }
  if (e.tag === 'Show') {
    const when = e.attrs.find((a) => a.kind === 'attr' && a.name === 'when')
    const fallback = classifyFallback('Show', e.attrs)
    if (fallback.kind === 'unsupported') throw refused(e, 'A `<Show>` with this `fallback`', 'Write the fallback as an element: `fallback={<Text>…</Text>}`.')
    if (when?.kind === 'attr') return choice(ctx.read(when.value), all(e.children), fallback.kind === 'view' ? all(fallback.children) : [])
  }
  throw refused(e, `\`<${e.tag}>\``, INSTEAD[e.tag] ?? `Put the \`<${e.tag}>\` beside the text in an \`<Inline>\`, or below it in a \`<Stack>\`.`)
}

const refused = (e: ExprIR, what: string, instead: string): Error =>
  thrownIn(e, new Error(`[Pyreon] ${what} stands inside a text. iOS and Android write a text as one string, which holds words, values and \`<Text>\`. ${instead}`))
