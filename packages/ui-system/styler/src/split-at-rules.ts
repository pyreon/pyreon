/**
 * `scan`, the one reader of CSS text the stylesheet uses, `closeCSS`, which
 * makes a text safe to put between `{` and `}`, and `splitAtRules`, which turns
 * one component's CSS into its top-level rules. Pure functions: no sheet state.
 */

/**
 * What a browser reads as one piece (CSS Syntax 3, "Tokenization"), so that a
 * bracket in it is not structure. In order:
 * - a raw `url(…)`, which before a quote is an ordinary function (group 1: what
 *   follows a space inside it; no file name has that);
 * - a run of plain words, numbers and brackets with nothing special in them:
 *   most of a text, taken in one step. It starts between two words and ends
 *   before a `url(` or a `u+` (group 2: a character after it that its last word
 *   goes on with);
 * - a comment;
 * - a string without its closing quote: `scan` looks whether that follows;
 * - `<!--`;
 * - a name with its `#` or `@`;
 * - brackets with nothing special in them;
 * - any other character.
 *
 * One space ends a hex escape and belongs to it.
 *
 * Nothing that can fail follows a repeated part, so a long text is not read
 * again from every place in it. A string repeats per escape and not per
 * character: Safari and Bun limit the repeats, and an embedded font is long.
 */
const TOKEN =
  /url\((?:[^"'(){}[\]\\*]*\)(?![-\w(\\+\0\x80-\uffff])|(?![ \t\n]*["'])[ \t\n]*(?:\\(?:[\da-f]{1,6}[ \t\n]?|[^\n])|[^\\) \t\n])*[ \t\n]*((?:\\[^]|[^\\)])*)\)?)|(?![-\w#])(?:[-\w#]|(?:[^-\w"'(){}[\];@#\\/<\0\x80-\uffff]|\([^"'(){}[\]\\*]*\))(?!u(?:rl\(|\+)))+([\\\0\x80-\uffff])?|\/\*[^]*?(?:\*\/|$)|"[^\\\n"]*(?:\\(?:[\da-f]{1,6}\n|[^])[^\\\n"]*)*|'[^\\\n']*(?:\\(?:[\da-f]{1,6}\n|[^])[^\\\n']*)*|<!--|(?:u\+|[#@])?(?:\\(?:[\da-f]{1,6}[ \t\n]?|[^\n])|[-\w\0\x80-\uffff])+|\([^"'(){}[\]\\*]*\)|[^]/gi

/** A name that is `url` in some browsers only: written with an escape, after `u+`, or after a character not all of them allow in a name. */
const UNCLEAR_NAME = /^[^/]*\\|(?:^u\+|[\0\x80-\uffff])[-\w]*url$/i

/** The token that starts at `index`. */
const tokenAt = (source: string, index: number): RegExpExecArray => {
  // Set each time: `visit` of a `scan` may scan another text.
  TOKEN.lastIndex = index
  const match = TOKEN.exec(source)
  if (match) return match
  // Any text matches, but Safari and Bun give up on a part with some 100,000 repeats
  // (seen in WebKit 27.2 and Bun 1.4.5). Chromium and Node read it.
  throw new Error(
    process.env.NODE_ENV !== 'production'
      ? `[Pyreon] styler: a part of this CSS is too long for the JavaScript engine to read. Is a closing quote or a \`;\` missing? Write an embedded file as a quoted \`url("…")\`.\n  at: ${source.slice(Math.max(0, index - 60), index + 140)}`
      : '[Pyreon] styler: CSS too long',
  )
}

/**
 * Read `css` the way a browser does. Calls `visit(token, index)` for what stands
 * outside every block: brackets, `;`, names (`@media`), and `;` for a `}` that
 * closes nothing.
 *
 * Returns the text closed: a bracket that is open at the end is closed there,
 * and `!!` stands where the text would end the block around it or browsers read
 * it differently (a `}` that closes nothing, a quote without its pair, a `url()`
 * without an end). `!!` is not valid in a declaration, a selector or a query, so
 * browsers skip the one that has it and continue with the next.
 */
export function scan(css: string, visit?: (token: string, index: number) => void): string {
  // With the `}` that the sheet writes after the text: a token without an end takes it.
  const source = `${css}}`
  const open: string[] = []
  let text = ''
  let copied = 0
  let before = ''
  for (let i = 0; i < css.length; ) {
    const match = tokenAt(source, i)
    let token = match[0]
    let end = i + token.length
    let written: string | undefined
    const first = token[0] as string
    const next = source[end] as string
    if (first === '"' || first === "'") {
      if (next === first) end++
      else {
        // A quote without its pair stands alone. Two of them, so that `url("` stays a function.
        end = i + 1
        written = `${first + first}!!`
      }
      token = source.slice(i, end)
    } else if (match[2]) {
      // Read the last word (`red\64`, `é`) as one name.
      while (/[-\w#]/.test(source[--end - 1] as string)) continue
      token = source.slice(i, end)
    }
    // A comment without an end is only a comment.
    if (end > css.length) written = first === '/' ? '' : '!!'
    else if (match[1]) written = '!!'
    else if (token === '(' && UNCLEAR_NAME.test(before)) written = '!!('
    else if (token === '}' && !open.length) {
      token = ';'
      written = '!!;'
    }
    if (open.length && token === open[open.length - 1]) open.pop()
    if (!open.length) visit?.(token, i)
    const kind = '({['.indexOf(token)
    if (kind >= 0) open.push(')}]'[kind] as string)
    if (written !== undefined) {
      text += css.slice(copied, i) + written
      copied = end
    }
    before = token
    i = end
  }

  return text + css.slice(copied) + open.reverse().join('')
}

/** `css` as a text that ends inside the block it is written into. Development builds say when that changes it. */
export function closeCSS(css: string): string {
  // As a browser does before it reads CSS.
  const source = css.replace(/\r\n?|\f/g, '\n')
  const closed = scan(source)
  if (process.env.NODE_ENV !== 'production' && closed !== source) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] styler: CSS that does not end where its rule ends (missing a closing brace or quote, or one too many?). A part of it is not used.\n  in: ${css.slice(0, 200)}\n  written as: ${closed.slice(0, 200)}\n  If the text comes from an interpolation, pass a value the app does not control through the \`style\` prop or a CSS variable.`,
    )
  }

  return closed
}

/** A rule hoisted out of a component's CSS into its own `@layer`. */
export interface LayeredRule {
  name: string
  rule: string
}

/** The rules one component's CSS splits into (see `splitAtRules`). */
export interface SplitRules {
  base: string
  atRules: string[]
  layered: LayeredRule[]
}

/** The at-rules `splitAtRules` may move out of the component's rule. */
const TRACKED = /^@(?:media|supports|container|layer)$/

/** The prelude of one it does move: any but `@layer`, or a `@layer` with one name (group 1). */
const MOVED = /^@(?:[^l]|layer\s+([\w.-]+)\s*$)/

/** How deep `splitAtRules` looks for a `@layer` in a block. Deeper ones stay nested. */
const MAX_DEPTH = 8

/** Trim a piece of CSS. A space after an escape at the end belongs to the escape. */
const tidy = (css: string): string => css.trim().replace(/\\[\da-f]{0,6}$/i, '$& ')

/**
 * Extract nested at-rules (@media, @supports, @container) from CSS text and
 * wrap their content in the given selector as separate top-level rules.
 *
 * A NAMED `@layer <name> { … }` block in the component's CSS (at the top
 * level, or inside one of those at-rules) is returned separately in `layered`:
 * its rules belong to the TOP-LEVEL layer `<name>`, not to a sublayer of the
 * component's own `layer` option. That is how `@pyreon/elements` puts a
 * per-instance `css` prop into `@layer instance` while the rest of the same
 * class stays in `@layer elements` — one class name, two layers. The caller
 * wraps each entry as `@layer <name>{rule}`. A layer block in a layer block is
 * the sublayer `name.inner`, as in CSS.
 *
 * Every text it returns is closed (see `scan`), so the rule around it ends
 * where the caller ends it, in a server's `<style>` too.
 */
export function splitAtRules(cssText: string, selector: string, depth = 0): SplitRules {
  const css = closeCSS(cssText)
  const atRules: string[] = []
  const layered: LayeredRule[] = []
  const unsplit = { base: css, atRules, layered }
  // Fast path: no at-rules to split
  if (!css.includes('@')) return unsplit

  const base: string[] = []
  let from = 0 // where the text not yet in `base` or a block starts
  let at = -1 // where the tracked at-rule starts
  let prelude = ''
  let layer: string | undefined
  const addBase = (to: number): void => {
    const part = tidy(css.slice(from, to))
    if (part) base.push(part)
  }

  scan(css, (char, i) => {
    if (at < 0) {
      if (TRACKED.test(char)) at = i
    } else if (char === ';') {
      // `@media x;` ended before any block: base text.
      at = -1
    } else if (char === '{') {
      prelude = tidy(css.slice(at, i))
      const moved = MOVED.exec(prelude)
      if (moved) {
        addBase(at)
        layer = moved[1]
        from = i + 1
      } else at = -1
    } else if (char === '}') {
      const inner = tidy(css.slice(from, i))
      const nested =
        depth < MAX_DEPTH && (layer || inner.includes('@layer'))
          ? splitAtRules(inner, selector, depth + 1)
          : { base: inner, atRules: [], layered: [] }
      // The layer block keeps the condition around it: `@layer y{@media X{.c{…}}}`.
      const wrap = (rule: string): string => (layer ? rule : `${prelude}{${rule}}`)
      if (nested.base) nested.atRules.unshift(`${selector}{${nested.base}}`)
      for (const rule of nested.atRules) {
        if (layer) layered.push({ name: layer, rule })
        else atRules.push(wrap(rule))
      }
      for (const l of nested.layered) layered.push({ name: layer ? `${layer}.${l.name}` : l.name, rule: wrap(l.rule) })
      at = -1
      from = i + 1
    }
  })
  if (!atRules.length && !layered.length) return unsplit
  addBase(css.length)

  return { base: base.join(' '), atRules, layered }
}
