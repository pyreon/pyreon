/**
 * `scan`, the one reader of CSS text the stylesheet uses, and `splitAtRules`,
 * which turns one component's CSS into its top-level rules. Pure functions: no
 * sheet state.
 */

/** A name from its first escape on: `\75rl`, `\:hover`. One space ends a hex escape and belongs to it. */
const ESCAPED_NAME = /(?:\\[\da-f]{1,6}[ \t\n\f\r]?|\\[^]|[-\w\x80-\uffff])+/iy

/** The name `url`, each letter escaped or not. */
const URL_NAME =
  /^(?:\\?u|\\0{0,4}[57]5[ \t\n\f\r]?)(?:\\?r|\\0{0,4}[57]2[ \t\n\f\r]?)(?:\\?l|\\0{0,4}[46]c[ \t\n\f\r]?)$/i

/** Everything before the name (`url`, `image-url`, `#url`) a text without escapes ends in. */
const BEFORE_NAME = /^[^]*[^-\w\x80-\uffff#@]/

/** Tokens whose content is not CSS structure, by first character. Group 1 is their end, empty when it is missing. */
const OPAQUE: Record<string, RegExp> = {
  '"': /"[^\\"]*(?:\\[^][^\\"]*)*("?)/y,
  "'": /'[^\\']*(?:\\[^][^\\']*)*('?)/y,
  '/': /\/\*[^]*?(\*\/|$)/y,
  // Only after the name `url`. Before a quote it is an ordinary function.
  '(': /\((?![ \t\n\f\r]*["'])[^\\)]*(?:\\[^][^\\)]*)*(\)?)/y,
}

/**
 * Read `css` the way a browser does and call `visit(char, index)` for what
 * stands outside every block: brackets, `;`, `@`, and `''` for a `}` that
 * closes nothing. Returns the text that would close what is still open at the
 * end (`''` when nothing is), or `null` when browsers read `css` differently.
 *
 * Braces in strings, comments, raw `url(…)` tokens, escapes, parentheses and
 * brackets are not structure: counting them split `.a{background:url("a}b.png")}`
 * in the middle of the string.
 */
export function scan(css: string, visit: (char: string, index: number) => void): string | null {
  // `<!--` is a token of its own, so the name in `<!--url(` is `url`.
  const mark = /<!--|[\\/"'(){}[\]@;]/g
  const open: string[] = []
  const closeWith = (end: string): string => end + open.reverse().join('')
  /** Keep `open` up to date, and visit what stands outside every block. */
  const structure = (char: string, i: number): void => {
    const closes = open.length > 0 && char === open[open.length - 1]
    if (closes) open.pop()
    if (open.length === 0) visit(char === '}' && !closes ? '' : char, i)
    const kind = '({['.indexOf(char)
    if (kind >= 0) open.push(')}]'[kind] as string)
  }

  let sure = true
  let nameFrom = 0
  while (mark.test(css)) {
    let i = mark.lastIndex - 1
    let char = css[i] as string
    // The name in front of `(` or an escape. Four characters tell `url` from the end of a longer one.
    let name = char === '(' || char === '\\' ? css.slice(Math.max(nameFrom, i - 4), i).replace(BEFORE_NAME, '') : ''
    nameFrom = char === '@' ? i : i + 1
    if (char === '\\') {
      ESCAPED_NAME.lastIndex = i
      if (!ESCAPED_NAME.test(css)) return closeWith(' ')
      name += css.slice(i, ESCAPED_NAME.lastIndex)
      i = mark.lastIndex = ESCAPED_NAME.lastIndex
      if (css[i] !== '(') continue
      mark.lastIndex++
      char = '('
    }

    const token = char !== '(' || URL_NAME.test(name) ? OPAQUE[char] : undefined
    if (token) {
      token.lastIndex = i
      const match = token.exec(css)
      if (match) {
        if (!match[1]) return closeWith(char === '/' ? '*/' : char === '(' ? ')' : char)
        mark.lastIndex = i + match[0].length
        // Browsers disagree on where `url(a \\)…)` ends.
        if (char === '(' && /\s\\/.test(match[0])) sure = false
        continue
      }
    }

    structure(char, i)
  }

  return closeWith('') || (sure ? '' : null)
}

/**
 * A NAMED `@layer <name> {` block opener, matched at the scan position. A
 * `@layer` block written inside a component's CSS is hoisted to that top-level
 * layer (see `splitAtRules`); anonymous blocks and ordering statements are not.
 */
const NESTED_LAYER_OPEN_RE = /@layer\s+([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\s*\{/y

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

const TRACKED_AT_RULE_RE = /^@(?:media|supports|container)\b/

/**
 * If a splittable block starts at `i` (`@media` / `@supports` / `@container`,
 * or a NAMED `@layer`), return its kind: `''` for a conditional group rule, the
 * layer name for a `@layer` block. `null` for anything else (`@keyframes`,
 * `@font-face`, an anonymous `@layer`, a `@layer a, b;` statement).
 */
function trackedAt(cssText: string, i: number): string | null {
  const remaining = cssText.slice(i, i + 20)
  if (TRACKED_AT_RULE_RE.test(remaining)) return ''
  if (!remaining.startsWith('@layer')) return null
  NESTED_LAYER_OPEN_RE.lastIndex = i
  const m = NESTED_LAYER_OPEN_RE.exec(cssText)

  return m ? (m[1] as string) : null
}

/**
 * Record one extracted block: `prefix { inner }` where `layer` is `''` for a
 * conditional group rule, or the name of a `@layer` block to hoist.
 */
function emitBlock(prefix: string, inner: string, layer: string, selector: string, out: SplitRules): void {
  if (layer !== '') {
    hoistLayer(layer, inner, selector, out.layered)
    return
  }
  if (!inner.includes('@layer')) {
    out.atRules.push(`${prefix}{${selector}{${inner}}}`)
    return
  }
  // `@media X { …; @layer y { … } }` — the layer block keeps the media
  // condition: `@layer y{@media X{.c{…}}}`.
  const nested = splitAtRules(inner, selector)
  if (nested.base) out.atRules.push(`${prefix}{${selector}{${nested.base}}}`)
  for (const r of nested.atRules) out.atRules.push(`${prefix}{${r}}`)
  for (const l of nested.layered) out.layered.push({ name: l.name, rule: `${prefix}{${l.rule}}` })
}

/**
 * Hoist the body of a `@layer <name> { … }` block written in a component's
 * CSS: split it like the component's own CSS (its `@media` blocks become their
 * own rules) and record every resulting rule under `name`. A layer block
 * nested inside it becomes the sublayer `name.inner`, as in CSS.
 */
function hoistLayer(name: string, body: string, selector: string, out: LayeredRule[]): void {
  const inner = splitAtRules(body, selector)
  if (inner.base) out.push({ name, rule: `${selector}{${inner.base}}` })
  for (const r of inner.atRules) out.push({ name, rule: r })
  for (const l of inner.layered) out.push({ name: `${name}.${l.name}`, rule: l.rule })
}

/**
 * Trim a piece of CSS. Not with `trim()`: a no-break space is part of a name in
 * CSS, and a space after `\` at the end belongs to the escape.
 */
const tidy = (css: string): string => css.replace(/^[ \t\n\f\r]+|[ \t\n\f\r]$/g, '').replace(/\\$/, '\\ ')

/** Development only: say what `splitAtRules` did to a text that would end the rule early. */
function warnRepair(css: string, missing: string | null, dropped: string): void {
  if (process.env.NODE_ENV !== 'production' && (missing !== '' || dropped)) {
    const what = missing
      ? `closed CSS that ends early with ${JSON.stringify(missing)}`
      : `dropped ${JSON.stringify((dropped || css).trim())}, it would end the rule early`
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] styler: ${what}.\n  in: ${css.slice(0, 200)}\n  If the text comes from an interpolation, pass a value the app does not control through the \`style\` prop or a CSS variable.`,
    )
  }
}

/**
 * Extract nested at-rules (@media, @supports, @container) from CSS text and
 * wrap their content in the given selector as separate top-level rules.
 *
 * A NAMED `@layer <name> { … }` block in the component's CSS (at the top
 * level, or directly inside one of those at-rules) is returned separately in
 * `layered`: its rules belong to the TOP-LEVEL layer `<name>`, not to a
 * sublayer of the component's own `layer` option. That is how
 * `@pyreon/elements` puts a per-instance `css` prop into `@layer instance`
 * while the rest of the same class stays in `@layer elements` — one class
 * name, two layers. The caller wraps each entry as `@layer <name>{rule}`.
 *
 * Every text it returns is closed, so the rule around it ends where the caller
 * ends it, in a server's `<style>` too:
 * - a `}` that closes nothing is dropped with the declaration in front of it;
 * - what is open at the end is closed, as a browser does when a stylesheet ends;
 * - a text that browsers read differently is dropped.
 */
export function splitAtRules(cssText: string, selector: string): SplitRules {
  const out: SplitRules = { base: '', atRules: [], layered: [] }
  const base: string[] = []
  let from = 0 // where the text not yet in `base` starts
  let current = 0 // where the current declaration or nested rule starts
  let dropped = ''
  let atStart = -1
  let atOpen = 0
  // The tracked block's kind: '' for @media/@supports/@container, else the @layer name.
  let atKind = ''

  const addBase = (to: number): void => {
    const part = tidy(cssText.slice(from, to))
    if (part) base.push(part)
  }

  const missing = scan(cssText, (char, i) => {
    if (char === '') {
      addBase(current)
      dropped += cssText.slice(current, i + 1)
      from = current = i + 1
      atStart = -1
    } else if (char === '@' && atStart < 0) {
      const kind = trackedAt(cssText, i)
      if (kind === null) return
      addBase(i)
      from = current = atStart = i
      atKind = kind
    } else if (char === '{') atOpen = i
    else if (char === '}') {
      current = i + 1
      if (atStart < 0) return
      // End of a tracked at-rule block — extract and wrap with selector
      const inner = tidy(cssText.slice(atOpen + 1, i))
      if (inner) emitBlock(tidy(cssText.slice(atStart, atOpen)), inner, atKind, selector, out)
      atStart = -1
      from = current
    } else if (char === ';') {
      // `@media x;` ended before any block: base text.
      atStart = -1
      current = i + 1
    }
  })

  // What a text that is closed first lost is said by the second pass.
  warnRepair(cssText, missing, missing === null ? '' : dropped)
  if (missing) return splitAtRules(cssText + missing, selector)
  if (missing === null) return splitAtRules('', selector)

  if (dropped || out.atRules.length > 0 || out.layered.length > 0) {
    // An at-rule without a block at the end has no effect.
    if (atStart < 0) addBase(cssText.length)
    out.base = base.join(' ')
  } else out.base = cssText

  return out
}
