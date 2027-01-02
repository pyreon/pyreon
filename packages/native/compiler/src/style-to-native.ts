// ============================================================================
// Inline `style={{ … }}` → native modifier lowering (the CSS-in-JS connector
// core), STATIC and DYNAMIC.
//
// A canonical `@pyreon/primitives` element (`<Stack>`, `<Button>`, …) may carry
// an inline `style={{ padding: 16, backgroundColor: '#2563eb', borderRadius: 8 }}`.
// On the web the DOM renderer applies it verbatim; before this module the
// PMTC emit read NO `style` prop, so it was SILENTLY DROPPED on both native
// targets (the same silent-drop class the a11y + data-testid lowerings closed).
//
// This module is the shared lowering: a flat CSS-in-JS style object → a list
// of SwiftUI `.modifier()` / Jetpack-Compose `Modifier.x()` chain entries, so
// iOS + Android stay in lockstep from ONE source. It is called from the single
// cross-cutting modifier builder per target (`emitSwiftLayoutModifiers` /
// `emitKotlinLayoutModifier`), reaching every canonical primitive through one insertion
// point — mirroring how `AccessibilityProps` lowers.
//
// TWO shapes lower:
//   • STATIC — `style={{ … }}` (object literal, literal values). The same
//     "styling resolves at COMPILE time" contract the token props hold.
//   • DYNAMIC — `style={cond ? {A} : {B}}` (a ternary of two object literals).
//     Each shared property lowers to a REACTIVE conditional-value modifier
//     (`.background(active ? A : B)` / `.background(if (active) A else B)`).
//     `cond` reads a signal → SwiftUI `@State` / Compose `mutableStateOf`, so
//     the style flips on state change with NO extra machinery — the exact
//     reactive mechanism the canonical-prop ternary emit already ships. This is
//     the make-or-break "dynamic resolution → reactive emit" of the native-UI
//     plan, proven on the simplest case (a primitive's own inline style) before
//     it is layered onto rocketstyle's dimension props. A NESTED ternary whose
//     every leaf is an object literal lowers the same way, one nested
//     conditional value per property — the shape a rocketstyle component with
//     several dynamic dimensions resolves to.
//
// Out of the DYNAMIC slice (v1, warned not dropped-silently): properties present
// in only SOME branches (asymmetric), and a padding box that is not a single
// all-sides value in every branch. Non-ternary dynamic (`style={obj}`,
// `cond && {A}`) warns + drops.
// ============================================================================

import type { ExprIR } from './types'

type Target = 'swift' | 'kotlin'

/** Emits a native boolean expression from a condition IR (target-specific;
 *  supplied by the caller, which owns the emit functions). */
export type CondEmitter = (cond: ExprIR) => string

export interface StyleLowerResult {
  /** Native modifier-chain entries, each beginning with `.` (Swift) or a
   *  Modifier extension call (Kotlin, WITHOUT the leading `Modifier`), emitted
   *  in a per-target canonical order. */
  modifiers: string[]
  /** User-visible warnings for dropped / dynamic / unparseable declarations. */
  warnings: string[]
  /** A TWO-element responsive array lowered to a size-class conditional, so
   *  the caller must inject the size-class read. Set only when used. */
  needsSizeClass?: boolean
}

// A simple (non-padding) slot's native form: `wrap(value)` is the full modifier;
// keeping value separate lets the DYNAMIC path combine two branches' values into
// one conditional expression through the SAME wrap.
interface SlotValue {
  wrap: (v: string) => string
  value: string
}

/** A side value: a literal number, or a native EXPRESSION string already
 *  parenthesised for interpolation (a responsive array lowered to a
 *  size-class conditional). Equality comparisons below work for both — two
 *  identical expressions compare equal, which is what the shorthand
 *  collapsing needs. */
type SideValue = number | string

interface PadBox {
  top?: SideValue
  right?: SideValue
  bottom?: SideValue
  left?: SideValue
}

/** A resolved border (uniform). `color`/`width` come from `borderWidth` +
 *  `borderColor` or the `border` shorthand; the shape's corner radius is the
 *  element's `borderRadius` (0 when absent). */
interface BorderSpec {
  width?: SideValue
  /** native Color literal */
  color?: string
  /** a non-solid border-style was requested (approximated as solid + warned). */
  nonSolid?: boolean
}

/** min/max width/height → one combined frame (Swift) / widthIn+heightIn (Compose). */
interface FrameConstraints {
  minW?: SideValue
  maxW?: SideValue
  minH?: SideValue
  maxH?: SideValue
}

interface LoweredObject {
  slots: Record<string, SlotValue>
  box: PadBox
  border: BorderSpec
  frame: FrameConstraints
  /** the `borderRadius` value (for the border shape), 0 when absent. */
  radiusValue: SideValue
  dropped: string[]
  dynamic: string[]
  /** Mobile-first responsive arrays — unistyle's idiom, warned separately. */
  responsive: string[]
  unparseable: string[]
  /** kotlin-only: `color` present (no Compose Modifier — warned). */
  kotlinColor: boolean
  /** `margin*` present — no native equivalent, warned. */
  marginWarn: boolean
  /** a responsive array lowered to a size-class conditional */
  needsSizeClass: boolean
}

// Web-only declarations that are a correct NO-OP on a native touch target —
// stripped with no warning (they carry no visual information to lose).
const STRIP = new Set<string>([
  'cursor',
  'userSelect',
  'webkitUserSelect',
  'pointerEvents',
  'transition',
  'transitionProperty',
  'transitionDuration',
  'transitionTimingFunction',
  'transitionDelay',
  'outline',
  'outlineWidth',
  'outlineStyle',
  'outlineColor',
  'outlineOffset',
  'appearance',
  'webkitAppearance',
  'webkitFontSmoothing',
  'mozOsxFontSmoothing',
  'willChange',
  'touchAction',
  'userDrag',
  'webkitUserDrag',
  'scrollBehavior',
  'overscrollBehavior',
  'resize',
  'content',
  'boxSizing',
  'listStyle',
  'listStyleType',
])

// Canonical modifier-chain order per target. SwiftUI wants
// `.padding().background().cornerRadius()` (background wraps the padded content,
// then rounds); Compose wants `.clip().background().padding()` (clip first so
// the fill is rounded, padding last so it insets content).
const ORDER: Record<Target, string[]> = {
  swift: [
    'padding', 'width', 'height', 'frameConstraints', 'aspectRatio',
    'background', 'radius', 'border', 'opacity', 'color',
  ],
  kotlin: [
    'width', 'height', 'frameConstraints', 'aspectRatio',
    'radius', 'background', 'border', 'padding', 'opacity',
  ],
}

// ── value parsers ───────────────────────────────────────────────────────────

/**
 * A CSS dimension → a unitless numeric value (interpreted as points/`dp`).
 * Accepts a JS number (unitless px) or a `"16px"` / `"16"` string. Any other
 * unit (`%`, `em`, `rem`, `vh`, …) has no fixed native size and returns null.
 */
export function parseDimension(v: string | number): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const s = v.trim()
  if (/^-?[\d.]+px$/.test(s)) return parseFloat(s)
  if (/^-?[\d.]+$/.test(s)) return parseFloat(s)
  return null
}

/**
 * A CSS color (`#rgb` / `#rrggbb` / `#rrggbbaa` / `rgb()` / `rgba()`) → a
 * per-target Color literal. Returns null for any other form (named colors,
 * `hsl()`, gradients, tokens) so the caller drops + warns.
 */
export function parseCssColor(v: string, target: Target): string | null {
  const rgba = cssToRgba(v)
  if (rgba === null) return null
  const [r, g, b, a] = rgba
  if (target === 'swift') {
    const f = (n: number) => (n / 255).toFixed(3)
    return `Color(.sRGB, red: ${f(r)}, green: ${f(g)}, blue: ${f(b)}, opacity: ${a.toFixed(3)})`
  }
  const alpha = Math.round(a * 255)
  const hex = ((alpha << 24) | (r << 16) | (g << 8) | b) >>> 0
  return `Color(0x${hex.toString(16).padStart(8, '0').toUpperCase()})`
}

// ── Text typography ───────────────────────────────────────────────────────────
//
// Typography (`fontSize`/`fontWeight`/`color`/`textAlign`/`fontStyle`) on a Text
// can't flow through the layout-modifier connector uniformly: SwiftUI wants a
// `.font(.system(size:weight:))` MODIFIER, but Compose wants `fontSize`/
// `fontWeight`/… as `Text(...)` CONSTRUCTOR ARGS (there is no Compose text
// modifier). So the Text emit extracts typography from its style object, emits
// it per-target, and passes the REST to the connector (background/padding/border).

/** Typography leaves lifted out of a Text's style object (literal values only). */
export interface TextTypography {
  fontSize?: number
  fontWeight?: string | number
  color?: string
  textAlign?: string
  fontStyle?: string
  /**
   * A REACTIVE color: a ternary of two literal colors
   * (`style={on() ? { color: '#0a0' } : { color: '#a00' }}`), which is what a
   * rocketstyle dimension flip on a `<Text>` resolves to.
   *
   * Swift lowers this through the style path as
   * `.foregroundColor(cond ? A : B)` because `foregroundColor` applies to any
   * View. Compose has no text-color MODIFIER — color is a `Text()` constructor
   * arg — so on Kotlin the value used to fall past the literal-only typography
   * extractor into the container path, where it was dropped with a warning.
   * Result: the SAME source rendered a coloured badge on iOS and an uncoloured
   * one on Android, which is precisely the parity break the shared-source model
   * exists to prevent.
   *
   * Held as pre-resolved per-branch native color expressions so the emitter can
   * build `color = if (cond) A else B` without re-parsing.
   */
  conditionalColor?: ConditionalColor
  /**
   * Letter spacing in points/sp (an absolute value — `0.5` or `'0.5px'`). Maps
   * cleanly 1:1: SwiftUI `.tracking(pt)` and Compose `letterSpacing = pt.sp`
   * both add the same uniform spacing after each character (CSS `letter-spacing`
   * semantics). Unlike `line-height` — a unitless multiplier on web but absolute
   * on native — letter-spacing carries no such fork, so it round-trips exactly.
   */
  letterSpacing?: number
}

/**
 * A reactive Text colour: a decision tree whose leaves are native colour expressions. One level is the common
 * `cond ? A : B`; deeper trees come from a nested style ternary — what a rocketstyle component with two or more
 * dynamic dimensions resolves to.
 */
export interface ConditionalColor {
  cond: ExprIR
  whenTrue: string | ConditionalColor
  whenFalse: string | ConditionalColor
}

const TYPOGRAPHY_KEYS = new Set([
  'fontSize', 'fontWeight', 'color', 'textAlign', 'fontStyle', 'letterSpacing',
])

/** A nested branch arrives parenthesized (`a ? (b ? {…} : {…}) : {…}`); the parens carry no meaning here. */
function unparen(e: ExprIR): ExprIR {
  while (e.kind === 'paren') e = e.inner
  return e
}

/** Style keys that draw a control's SURFACE (its fill or its outline). */
const SURFACE_KEYS = new Set(['background', 'backgroundColor', 'border', 'borderWidth', 'borderColor'])

/**
 * Whether an inline `style` value draws the element's own surface — a
 * background or a border — in ANY branch of a style tree.
 *
 * The web primitives merge the author's `style` OVER their built-in chrome, so
 * an app-set background or border replaces the default fill / outline. The
 * Swift emit gives `<Button>` and `<Field>` system chrome by default
 * (`.borderedProminent`, `.roundedBorder`); when the app styled the surface
 * itself, that chrome is left off, so the app's look wins instead of being
 * drawn on top of (or underneath) a second one.
 */
export function styleDrawsSurface(e: ExprIR): boolean {
  const n = unparen(e)
  if (n.kind === 'object') return n.fields.some((f) => SURFACE_KEYS.has(f.name))
  if (n.kind === 'ternary') return styleDrawsSurface(n.then) || styleDrawsSurface(n.otherwise)
  return false
}

/**
 * The axes along which an inline `style` gives its element a definite MAXIMUM size natively — the bound a scrollable
 * nested inside needs on its scroll axis (Compose throws at measure time when a `LazyColumn` or a `verticalScroll`
 * is measured with an infinite maximum height). Exactly what the emit writes: a fixed `height` (`.height(n.dp)`) or a
 * `maxHeight` (`.heightIn(max = n.dp)`) bounds the vertical axis, `width` / `maxWidth` the horizontal one. A percentage
 * or any other unit lowers to nothing and bounds nothing (`fillMaxHeight()` keeps an infinite constraint infinite), and
 * a conditional style bounds an axis only when every branch does. `minHeight` and `aspectRatio` are not counted.
 */
export function styleBoundedAxes(styleValue: ExprIR): ('vertical' | 'horizontal')[] {
  const leaves: { name: string; value: ExprIR }[][] = []
  const collect = (node: ExprIR): boolean => {
    const e = unparen(node)
    if (e.kind === 'object') return leaves.push(e.fields) > 0
    return e.kind === 'ternary' && collect(e.then) && collect(e.otherwise)
  }
  if (!collect(styleValue)) return []
  const lowered = leaves.map((fields) => lowerObject(fields, 'kotlin'))
  const bounds = (size: 'height' | 'width', max: 'maxH' | 'maxW'): boolean =>
    lowered.every((lo) => lo.slots[size] !== undefined || lo.frame[max] !== undefined)

  return [...(bounds('height', 'maxH') ? (['vertical'] as const) : []), ...(bounds('width', 'maxW') ? (['horizontal'] as const) : [])]
}

/** The literal `color` of an object-literal style branch, if it has one. */
function literalColorOf(e: ExprIR): string | undefined {
  if (e.kind !== 'object') return undefined
  for (const f of e.fields) {
    if (f.name === 'color' && f.value.kind === 'literal' && typeof f.value.value === 'string') {
      return f.value.value
    }
  }
  return undefined
}

/** A style decision tree's colour as native Kotlin colour expressions, or undefined unless EVERY leaf has a
 *  literal colour that parses (a colour on only some leaves has no value to fall back to). */
function kotlinColorTree(node: ExprIR): string | ConditionalColor | undefined {
  const e = unparen(node)
  if (e.kind === 'ternary') {
    const whenTrue = kotlinColorTree(e.then)
    const whenFalse = kotlinColorTree(e.otherwise)
    return whenTrue !== undefined && whenFalse !== undefined ? { cond: e.cond, whenTrue, whenFalse } : undefined
  }
  const c = literalColorOf(e)
  return c === undefined ? undefined : (parseCssColor(c, 'kotlin') ?? undefined)
}

/** The same decision tree with `color` removed from every leaf, so the container
 *  path still lowers whatever else each leaf carries. */
function stripColorFromTernary(node: ExprIR): ExprIR {
  const t = unparen(node)
  if (t.kind === 'ternary') return { ...t, then: stripColorFromTernary(t.then), otherwise: stripColorFromTernary(t.otherwise) }
  return t.kind === 'object'
    ? { kind: 'object', fields: t.fields.filter((f) => f.name !== 'color'), spreads: t.spreads ?? [] }
    : t
}

/** Split a Text's style object into typography leaves + the remaining style
 *  (background/padding/border/etc.) the connector still lowers. Non-object /
 *  non-literal typography values are left in `rest` (unchanged connector path). */
export function extractTextTypography(
  styleValue: ExprIR,
  target: 'swift' | 'kotlin' = 'swift',
): { typo: TextTypography; rest: ExprIR } {
  // `style={cond ? { … } : { … }}` — the shape a rocketstyle dimension flip on
  // a <Text> resolves to. Only the KOTLIN path needs this: Compose has no
  // text-color modifier, so a colour left in the container style is dropped.
  // Swift keeps its existing behaviour byte-for-byte (its `.foregroundColor`
  // works on any View, so the style path already handles the ternary).
  if (target === 'kotlin' && styleValue.kind === 'ternary') {
    const tree = kotlinColorTree(styleValue)
    if (tree !== undefined && typeof tree !== 'string') {
      return {
        typo: { conditionalColor: tree },
        // The colour is consumed here; hand the container path the REST of
        // each leaf so padding/background on the same ternary still lower.
        rest: stripColorFromTernary(styleValue),
      }
    }
  }
  if (styleValue.kind !== 'object') return { typo: {}, rest: styleValue }
  const typo: TextTypography = {}
  const restFields: { name: string; value: ExprIR }[] = []
  for (const f of styleValue.fields) {
    const v = f.value.kind === 'literal' ? f.value.value : undefined
    if (TYPOGRAPHY_KEYS.has(f.name) && v !== undefined) {
      if (f.name === 'fontSize' && typeof v === 'number') typo.fontSize = v
      // `fontWeight`/`color`/`textAlign` each resolve through a lookup table or
      // parser keyed on THIS target, and an unresolvable value (`'ultralight'`,
      // `'rebeccapurple'`, `'justify'`) used to be accepted into `typo` anyway
      // — the consuming `swiftTextTypographyModifiers`/Kotlin twin then found
      // no match and emitted NOTHING, with the field gone from `rest` too, so
      // the whole property vanished with zero warnings. `letterSpacing` right
      // below already validates before accepting; mirror it here so an
      // unresolvable value falls back to `rest` and gets the same downstream
      // "unhandled style key" warning the identical value gets on a non-Text
      // element.
      else if (
        f.name === 'fontWeight' &&
        (typeof v === 'string' || typeof v === 'number') &&
        (target === 'swift' ? SWIFT_WEIGHT : KOTLIN_WEIGHT)[String(v)]
      ) {
        typo.fontWeight = v
      } else if (
        f.name === 'color' &&
        typeof v === 'string' &&
        parseCssColor(v, target)
      ) {
        typo.color = v
      } else if (
        f.name === 'textAlign' &&
        typeof v === 'string' &&
        (target === 'swift' ? SWIFT_ALIGN : KOTLIN_ALIGN)[v]
      ) {
        typo.textAlign = v
      } else if (f.name === 'fontStyle' && typeof v === 'string') typo.fontStyle = v
      else if (f.name === 'letterSpacing' && (typeof v === 'number' || typeof v === 'string')) {
        const n = parseDimension(v)
        if (n !== null) typo.letterSpacing = n
        else restFields.push(f) // non-dimension (e.g. 'normal', a token) → drop+warn downstream
      } else restFields.push(f)
    } else {
      restFields.push(f)
    }
  }
  return { typo, rest: { kind: 'object', fields: restFields, spreads: styleValue.spreads ?? [] } }
}

const SWIFT_WEIGHT: Record<string, string> = {
  normal: '.regular', regular: '.regular', medium: '.medium', semibold: '.semibold',
  bold: '.bold', '400': '.regular', '500': '.medium', '600': '.semibold', '700': '.bold',
}
const SWIFT_ALIGN: Record<string, string> = {
  left: '.leading', start: '.leading', center: '.center', right: '.trailing', end: '.trailing',
}

/** SwiftUI typography → trailing `.font(.system(...)).foregroundColor(...)…` modifiers. */
export function swiftTextTypographyModifiers(typo: TextTypography): string {
  let out = ''
  if (typo.fontSize !== undefined || typo.fontWeight !== undefined) {
    const parts: string[] = []
    if (typo.fontSize !== undefined) parts.push(`size: ${typo.fontSize}`)
    const w = typo.fontWeight !== undefined ? SWIFT_WEIGHT[String(typo.fontWeight)] : undefined
    if (w) parts.push(`weight: ${w}`)
    if (parts.length > 0) out += `.font(.system(${parts.join(', ')}))`
  }
  if (typo.color !== undefined) {
    const c = parseCssColor(typo.color, 'swift')
    if (c) out += `.foregroundColor(${c})`
  }
  if (typo.textAlign !== undefined && SWIFT_ALIGN[typo.textAlign]) {
    out += `.multilineTextAlignment(${SWIFT_ALIGN[typo.textAlign]})`
  }
  if (typo.fontStyle === 'italic') out += '.italic()'
  // CSS `letter-spacing` → SwiftUI `.tracking(pt)` (uniform trailing spacing per
  // character; iOS 16+, deployment target is 17). 1:1 with Compose's `letterSpacing`.
  if (typo.letterSpacing !== undefined) out += `.tracking(${typo.letterSpacing})`
  return out
}

const KOTLIN_WEIGHT: Record<string, string> = {
  normal: 'FontWeight.Normal', regular: 'FontWeight.Normal', medium: 'FontWeight.Medium',
  semibold: 'FontWeight.SemiBold', bold: 'FontWeight.Bold', '400': 'FontWeight.Normal',
  '500': 'FontWeight.Medium', '600': 'FontWeight.SemiBold', '700': 'FontWeight.Bold',
}
const KOTLIN_ALIGN: Record<string, string> = {
  left: 'TextAlign.Start', start: 'TextAlign.Start', center: 'TextAlign.Center',
  right: 'TextAlign.End', end: 'TextAlign.End',
}

/** Compose typography → leading `, fontSize = …, fontWeight = …` Text() args. */
export function kotlinTextTypographyArgs(
  typo: TextTypography,
  emitCond?: (e: ExprIR) => string,
): string {
  const args: string[] = []
  if (typo.fontSize !== undefined) args.push(`fontSize = ${typo.fontSize}.sp`)
  if (typo.fontWeight !== undefined && KOTLIN_WEIGHT[String(typo.fontWeight)]) {
    args.push(`fontWeight = ${KOTLIN_WEIGHT[String(typo.fontWeight)]}`)
  }
  if (typo.color !== undefined) {
    const c = parseCssColor(typo.color, 'kotlin')
    if (c) args.push(`color = ${c}`)
  }
  if (typo.conditionalColor !== undefined && emitCond !== undefined) {
    // `color = if (cond) A else B` — Compose takes colour as a Text()
    // constructor arg, so a reactive colour threads here rather than through a
    // modifier (Swift's `.foregroundColor` applies to any View, so it needs no
    // equivalent). Rendering the condition is the EMITTER's job, so it arrives
    // as a callback rather than this module reaching into ExprIR emission.
    const render = (c: ConditionalColor, nested: boolean): string => {
      const side = (v: string | ConditionalColor): string => (typeof v === 'string' ? v : render(v, true))
      const expr = `if (${emitCond(c.cond)}) ${side(c.whenTrue)} else ${side(c.whenFalse)}`
      return nested ? `(${expr})` : expr
    }
    args.push(`color = ${render(typo.conditionalColor, false)}`)
  }
  if (typo.textAlign !== undefined && KOTLIN_ALIGN[typo.textAlign]) {
    args.push(`textAlign = ${KOTLIN_ALIGN[typo.textAlign]}`)
  }
  if (typo.fontStyle === 'italic') args.push('fontStyle = FontStyle.Italic')
  // CSS `letter-spacing` → Compose `letterSpacing = pt.sp` — 1:1 with SwiftUI's
  // `.tracking(pt)` (same absolute per-character spacing).
  if (typo.letterSpacing !== undefined) args.push(`letterSpacing = ${typo.letterSpacing}.sp`)
  return args.length > 0 ? ', ' + args.join(', ') : ''
}

function cssToRgba(css: string): [number, number, number, number] | null {
  const s = css.trim().toLowerCase()
  const fn = s.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/,
  )
  if (fn) {
    const r = clampByte(+fn[1]!)
    const g = clampByte(+fn[2]!)
    const b = clampByte(+fn[3]!)
    const a = fn[4] !== undefined ? clamp01(+fn[4]) : 1
    return [r, g, b, a]
  }
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/)
  if (hex) {
    let h = hex[1]!
    if (h.length === 3) h = h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]!
    const r = parseInt(h.slice(0, 2), 16)
    const g = parseInt(h.slice(2, 4), 16)
    const b = parseInt(h.slice(4, 6), 16)
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
    return [r, g, b, a]
  }
  return null
}

const clampByte = (n: number): number => Math.max(0, Math.min(255, Math.round(n)))
const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))

/** A 1-to-4-value box shorthand → resolved sides, or null if any token fails. */
function expandBoxShorthand(v: string | number): Required<PadBox> | null {
  if (typeof v === 'number') {
    const n = parseDimension(v)
    return n === null ? null : { top: n, right: n, bottom: n, left: n }
  }
  const nums = v.trim().split(/\s+/).map(parseDimension)
  if (nums.some((n) => n === null)) return null
  const [a, b, c, d] = nums as number[]
  switch (nums.length) {
    case 1:
      return { top: a!, right: a!, bottom: a!, left: a! }
    case 2:
      return { top: a!, right: b!, bottom: a!, left: b! }
    case 3:
      return { top: a!, right: b!, bottom: c!, left: b! }
    case 4:
      return { top: a!, right: b!, bottom: c!, left: d! }
    default:
      return null
  }
}

// ── lower one style object to per-slot values ───────────────────────────────

function lowerObject(fields: { name: string; value: ExprIR }[], target: Target): LoweredObject {
  const slots: Record<string, SlotValue> = {}
  const box: PadBox = {}
  const border: BorderSpec = {}
  const frame: FrameConstraints = {}
  let radiusValue: SideValue = 0
  let needsSizeClass = false
  const dropped: string[] = []
  const dynamic: string[] = []
  const unparseable: string[] = []
  const responsive: string[] = []
  let kotlinColor = false
  let marginWarn = false

  const lit = (f: { name: string; value: ExprIR }): string | number | undefined => {
    if (f.value.kind !== 'literal') {
      // A mobile-first ARRAY is unistyle's core idiom, not an arbitrary
      // dynamic value — the author DID write literals. Telling them to "use a
      // literal" is wrong and unactionable, so it gets its own diagnostic.
      if (f.value.kind === 'array') responsive.push(f.name)
      else dynamic.push(f.name)
      return undefined
    }
    const v = f.value.value
    return typeof v === 'string' || typeof v === 'number' ? v : undefined
  }
  /**
   * A mobile-first responsive array with EXACTLY TWO entries lowers to a
   * size-class conditional: `[compact, regular]`.
   *
   * Two is the only length that maps losslessly. Native resolves two size
   * classes (the 600dp boundary `useSizeClass` already uses), not N
   * breakpoints — a three-element array's middle band spans BOTH classes, so
   * collapsing it would silently pick a wrong value for part of its range.
   * Longer arrays therefore keep the refusal + diagnostic.
   */
  const responsiveDim = (f: { name: string; value: ExprIR }): string | undefined => {
    if (f.value.kind !== 'array' || f.value.elements.length !== 2) return undefined
    const parts: number[] = []
    for (const el of f.value.elements) {
      if (el.kind !== 'literal') return undefined
      const n = parseDimension(el.value as string | number)
      if (n === null) return undefined
      parts.push(n)
    }
    const [compact, regular] = parts as [number, number]
    needsSizeClass = true
    // Parenthesised so it interpolates safely everywhere the formatters put a
    // number — including Kotlin's `${v}.dp` suffix.
    return target === 'swift'
      ? `(pyreonSizeClass == .regular ? ${regular} : ${compact})`
      : `(if (LocalConfiguration.current.screenWidthDp >= 600) ${regular} else ${compact})`
  }

  const dim = (f: { name: string; value: ExprIR }): SideValue | undefined => {
    const resp = responsiveDim(f)
    if (resp !== undefined) return resp
    const raw = lit(f)
    if (raw === undefined) return undefined
    const n = parseDimension(raw)
    if (n === null) {
      unparseable.push(f.name)
      return undefined
    }
    return n
  }

  for (const field of fields) {
    const name = field.name
    if (STRIP.has(name)) continue
    switch (name) {
      case 'padding': {
        // A responsive `padding: [a, b]` is uniform on all four sides per
        // size class, so it fills the box directly — the shorthand expander
        // works on CSS strings and cannot carry an expression.
        const resp = responsiveDim(field)
        if (resp !== undefined) {
          box.top = resp
          box.right = resp
          box.bottom = resp
          box.left = resp
          break
        }
        const raw = lit(field)
        if (raw === undefined) break
        const b = expandBoxShorthand(raw)
        if (b === null) unparseable.push(name)
        else Object.assign(box, b)
        break
      }
      case 'paddingTop':
      case 'paddingRight':
      case 'paddingBottom':
      case 'paddingLeft': {
        const n = dim(field)
        if (n !== undefined) box[name.slice(7).toLowerCase() as keyof PadBox] = n
        break
      }
      case 'paddingX':
      case 'paddingHorizontal': {
        const n = dim(field)
        if (n !== undefined) {
          box.left = n
          box.right = n
        }
        break
      }
      case 'paddingY':
      case 'paddingVertical': {
        const n = dim(field)
        if (n !== undefined) {
          box.top = n
          box.bottom = n
        }
        break
      }
      case 'background':
      case 'backgroundColor': {
        const raw = lit(field)
        if (raw === undefined) break
        const c = parseCssColor(String(raw), target)
        if (c === null) unparseable.push(name)
        else slots.background = { wrap: (v) => `.background(${v})`, value: c }
        break
      }
      case 'borderRadius': {
        const n = dim(field)
        if (n !== undefined) {
          radiusValue = n
          slots.radius =
            target === 'swift'
              ? { wrap: (v) => `.cornerRadius(${v})`, value: String(n) }
              : { wrap: (v) => `.clip(RoundedCornerShape(${v}.dp))`, value: String(n) }
        }
        break
      }
      case 'borderWidth': {
        const n = dim(field)
        if (n !== undefined) border.width = n
        break
      }
      case 'borderColor': {
        const raw = lit(field)
        if (raw === undefined) break
        const c = parseCssColor(String(raw), target)
        if (c === null) unparseable.push(name)
        else border.color = c
        break
      }
      case 'borderStyle': {
        const raw = lit(field)
        if (raw !== undefined && raw !== 'solid' && raw !== 'none') border.nonSolid = true
        break
      }
      case 'border': {
        // `border: '1px solid #2563eb'` shorthand — width / style / color in any
        // order. A signal-valued shorthand is dynamic → warned by lit().
        const raw = lit(field)
        if (raw === undefined) break
        const parsed = parseBorderShorthand(String(raw), target)
        if (parsed === null) {
          unparseable.push(name)
          break
        }
        if (parsed.width !== undefined) border.width = parsed.width
        if (parsed.color !== undefined) border.color = parsed.color
        if (parsed.nonSolid) border.nonSolid = true
        break
      }
      case 'opacity': {
        const raw = lit(field)
        if (raw === undefined) break
        const n = typeof raw === 'number' ? raw : parseFloat(raw)
        if (!Number.isFinite(n)) unparseable.push(name)
        else
          slots.opacity =
            target === 'swift'
              ? { wrap: (v) => `.opacity(${v})`, value: String(n) }
              : // `f` is a Kotlin FLOAT-LITERAL suffix — it must sit on each
                // numeric value, NOT after the wrap: in the dynamic path the
                // value becomes `(if (c) 1 else 0.7)` and `(…)f` is a syntax
                // error (unlike `.dp`, an extension on the expression result).
                { wrap: (v) => `.alpha(${v})`, value: `${n}f` }
        break
      }
      case 'width': {
        const n = dim(field)
        if (n !== undefined)
          slots.width =
            target === 'swift'
              ? { wrap: (v) => `.frame(width: ${v})`, value: String(n) }
              : { wrap: (v) => `.width(${v}.dp)`, value: String(n) }
        break
      }
      case 'height': {
        const n = dim(field)
        if (n !== undefined)
          slots.height =
            target === 'swift'
              ? { wrap: (v) => `.frame(height: ${v})`, value: String(n) }
              : { wrap: (v) => `.height(${v}.dp)`, value: String(n) }
        break
      }
      case 'minWidth':
      case 'maxWidth':
      case 'minHeight':
      case 'maxHeight': {
        const n = dim(field)
        if (n !== undefined) {
          const key = { minWidth: 'minW', maxWidth: 'maxW', minHeight: 'minH', maxHeight: 'maxH' }[
            name
          ] as keyof FrameConstraints
          frame[key] = n
        }
        break
      }
      case 'aspectRatio': {
        const raw = lit(field)
        if (raw === undefined) break
        const r = parseAspectRatio(raw)
        if (r === null) {
          unparseable.push(name)
          break
        }
        slots.aspectRatio =
          target === 'swift'
            ? { wrap: (v) => `.aspectRatio(${v}, contentMode: .fit)`, value: r }
            : { wrap: (v) => `.aspectRatio(${v}f)`, value: r }
        break
      }
      case 'margin':
      case 'marginTop':
      case 'marginRight':
      case 'marginBottom':
      case 'marginLeft':
      case 'marginHorizontal':
      case 'marginVertical': {
        // Margin has no native equivalent — SwiftUI/Compose have no outer margin
        // box (spacing lives on the PARENT via padding / a Spacer). Warn, drop.
        marginWarn = true
        break
      }
      case 'color': {
        const raw = lit(field)
        if (raw === undefined) break
        const c = parseCssColor(String(raw), target)
        if (c === null) unparseable.push(name)
        else if (target === 'kotlin') kotlinColor = true
        else slots.color = { wrap: (v) => `.foregroundColor(${v})`, value: c }
        break
      }
      default:
        dropped.push(name)
    }
  }
  return {
    slots, box, border, frame, radiusValue, dropped, dynamic,
    responsive, unparseable, kotlinColor, marginWarn,
    needsSizeClass,
  }
}

/** A CSS `aspect-ratio` — a number (`1.5`) or a `"W / H"` ratio (`"16 / 9"`) → a
 *  Float-literal string, or null. */
function parseAspectRatio(v: string | number): string | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? String(v) : null
  const s = v.trim()
  const slash = s.match(/^([\d.]+)\s*\/\s*([\d.]+)$/)
  if (slash) {
    const w = parseFloat(slash[1]!)
    const h = parseFloat(slash[2]!)
    // Both operands need the SAME positivity guard the number/plain forms
    // above and below already apply -- `'0 / 9'` (or a negative w) slipped
    // through with only `h > 0` checked, emitting a degenerate 0 ratio.
    return w > 0 && h > 0 ? (w / h).toFixed(4).replace(/\.?0+$/, '') : null
  }
  const n = parseFloat(s)
  return Number.isFinite(n) && n > 0 ? String(n) : null
}

/** min/max width/height → one combined `.frame(…)` (Swift) / `.widthIn`+`.heightIn` (Compose). */
function emitFrameConstraints(f: FrameConstraints, target: Target): string | undefined {
  const { minW, maxW, minH, maxH } = f
  if (minW === undefined && maxW === undefined && minH === undefined && maxH === undefined) {
    return undefined
  }
  if (target === 'swift') {
    const args: string[] = []
    if (minW !== undefined) args.push(`minWidth: ${minW}`)
    if (maxW !== undefined) args.push(`maxWidth: ${maxW}`)
    if (minH !== undefined) args.push(`minHeight: ${minH}`)
    if (maxH !== undefined) args.push(`maxHeight: ${maxH}`)
    return `.frame(${args.join(', ')})`
  }
  const parts: string[] = []
  if (minW !== undefined || maxW !== undefined) {
    const a: string[] = []
    if (minW !== undefined) a.push(`min = ${minW}.dp`)
    if (maxW !== undefined) a.push(`max = ${maxW}.dp`)
    parts.push(`.widthIn(${a.join(', ')})`)
  }
  if (minH !== undefined || maxH !== undefined) {
    const a: string[] = []
    if (minH !== undefined) a.push(`min = ${minH}.dp`)
    if (maxH !== undefined) a.push(`max = ${maxH}.dp`)
    parts.push(`.heightIn(${a.join(', ')})`)
  }
  return parts.join('')
}

/** Parse a `border` shorthand (`"1px solid #2563eb"`, tokens in any order). */
function parseBorderShorthand(
  v: string,
  target: Target,
): { width?: number; color?: string; nonSolid?: boolean } | null {
  const tokens = v.trim().split(/\s+/)
  const out: { width?: number; color?: string; nonSolid?: boolean } = {}
  let matched = false
  for (const tok of tokens) {
    if (tok === 'solid' || tok === 'none') {
      matched = true
      continue
    }
    if (['dashed', 'dotted', 'double', 'groove', 'ridge', 'inset', 'outset'].includes(tok)) {
      out.nonSolid = true
      matched = true
      continue
    }
    const dim = parseDimension(tok)
    if (dim !== null) {
      out.width = dim
      matched = true
      continue
    }
    const color = parseCssColor(tok, target)
    if (color !== null) {
      out.color = color
      matched = true
    }
  }
  return matched ? out : null
}

/**
 * The border → one modifier, coordinated with the corner radius.
 * - Swift  → `.overlay(RoundedRectangle(cornerRadius: R).stroke(color, lineWidth: W))`
 * - Kotlin → `.border(BorderStroke(W.dp, color), RoundedCornerShape(R.dp))`
 * Returns undefined when width or color is missing (an incomplete border can't
 * render — the caller warns).
 */
function emitBorder(border: BorderSpec, radius: SideValue, target: Target): string | undefined {
  if (border.width === undefined || border.color === undefined) return undefined
  const w = border.width
  const c = border.color
  if (target === 'swift') {
    return `.overlay(RoundedRectangle(cornerRadius: ${radius}).stroke(${c}, lineWidth: ${w}))`
  }
  return `.border(BorderStroke(${w}.dp, ${c}), RoundedCornerShape(${radius}.dp))`
}

// ── emit ────────────────────────────────────────────────────────────────────

/** The resolved padding box → the minimal native modifier form (static). */
function emitPadding(box: PadBox, target: Target): string | undefined {
  const { top, right, bottom, left } = box
  if (top === undefined && right === undefined && bottom === undefined && left === undefined) {
    return undefined
  }
  if (top !== undefined && top === right && top === bottom && top === left) {
    return target === 'swift' ? `.padding(${top})` : `.padding(${top}.dp)`
  }
  const hOnly = left !== undefined && left === right && top === undefined && bottom === undefined
  const vOnly = top !== undefined && top === bottom && left === undefined && right === undefined
  if (hOnly && !vOnly) {
    return target === 'swift'
      ? `.padding(.horizontal, ${left})`
      : `.padding(horizontal = ${left}.dp)`
  }
  if (vOnly && !hOnly) {
    return target === 'swift' ? `.padding(.vertical, ${top})` : `.padding(vertical = ${top}.dp)`
  }
  if (top !== undefined && top === bottom && left !== undefined && left === right) {
    return target === 'swift'
      ? `.padding(.vertical, ${top}).padding(.horizontal, ${left})`
      : `.padding(horizontal = ${left}.dp, vertical = ${top}.dp)`
  }
  if (target === 'swift') {
    const p: string[] = []
    if (top !== undefined) p.push(`.padding(.top, ${top})`)
    if (left !== undefined) p.push(`.padding(.leading, ${left})`)
    if (bottom !== undefined) p.push(`.padding(.bottom, ${bottom})`)
    if (right !== undefined) p.push(`.padding(.trailing, ${right})`)
    return p.join('')
  }
  const args: string[] = []
  if (left !== undefined) args.push(`start = ${left}.dp`)
  if (top !== undefined) args.push(`top = ${top}.dp`)
  if (right !== undefined) args.push(`end = ${right}.dp`)
  if (bottom !== undefined) args.push(`bottom = ${bottom}.dp`)
  return `.padding(${args.join(', ')})`
}

function condExpr(target: Target, cond: string, a: string, b: string): string {
  return target === 'swift' ? `((${cond}) ? ${a} : ${b})` : `(if (${cond}) ${a} else ${b})`
}

function collectWarnings(lo: LoweredObject, tag: string): string[] {
  const w: string[] = []
  const hasW = lo.border.width !== undefined
  const hasC = lo.border.color !== undefined
  if (hasW !== hasC) {
    w.push(
      `<${tag} style={…}>: a border needs BOTH borderWidth and borderColor (only ${
        hasW ? 'borderWidth' : 'borderColor'
      } was given) — no border was emitted.`,
    )
  }
  if (lo.border.nonSolid && hasW && hasC) {
    w.push(
      `<${tag} style={{ borderStyle }}>: only a solid border lowers to native — the non-solid style was approximated as solid.`,
    )
  }
  if (lo.marginWarn) {
    w.push(
      `<${tag} style={{ margin }}>: CSS \`margin\` has no native equivalent (SwiftUI/Compose have no outer-margin box) — it was dropped. Put spacing on the PARENT via its \`padding\`/\`gap\`, or add a <Spacer/>.`,
    )
  }
  if (lo.kotlinColor) {
    w.push(
      `<${tag} style={{ color }}>: CSS \`color\` on a container has no Compose Modifier — set the color on the <Text> primitive (or via LocalContentColor) for Android. Lowered on iOS only.`,
    )
  }
  if (lo.responsive.length > 0) {
    w.push(
      `<${tag} style={…}>: [${lo.responsive.join(', ')}] use a mobile-first RESPONSIVE ARRAY. Native has no media queries — iOS and Android resolve two size classes (compact / regular at 600dp), not N breakpoints, so an N-element array cannot be resolved losslessly and was dropped rather than guessed. Branch explicitly instead: \`const sc = useSizeClass()\` then \`style={sc() === 'regular' ? { … } : { … }}\` — a two-literal ternary DOES lower.`,
    )
  }
  if (lo.dynamic.length > 0) {
    w.push(
      `<${tag} style={…}>: inline-style value(s) [${lo.dynamic.join(', ')}] are not literal — a dynamic style value resolves at RUNTIME and has no compile-time native lowering (dropped). Use a literal, a two-literal ternary (style={cond ? {…} : {…}}), or a per-target adapter (Layer 4).`,
    )
  }
  if (lo.unparseable.length > 0) {
    w.push(
      `<${tag} style={…}>: inline-style value(s) [${lo.unparseable.join(
        ', ',
      )}] could not be parsed to a native value (dropped) — colors must be #hex / rgb() / rgba(); dimensions must be a number or "Npx".`,
    )
  }
  if (lo.dropped.length > 0) {
    const n = lo.dropped.length
    w.push(
      `<${tag} style={…}>: CSS propert${n === 1 ? 'y' : 'ies'} [${lo.dropped.join(', ')}] ha${
        n === 1 ? 's' : 've'
      } no native lowering yet and w${n === 1 ? 'as' : 'ere'} dropped. Use a canonical prop where one exists (padding/background/radius/gap/align), or a per-target adapter (Layer 4).`,
    )
  }
  return w
}

/**
 * Lower an inline `style` value to native modifiers. `styleValue` is the IR of
 * the `style` attribute's value: an object literal (STATIC) or a ternary of two
 * object literals (DYNAMIC — needs `emitCond`).
 */
/**
 * The condition identifier a style ternary keys on to mean "this pressable is
 * being pressed". A frontend (rocketstyle's `active:` block) emits
 * `style={__pyPressed ? {pressed} : {plain}}`; the Button / Press emitters own
 * the press state and bind this name inside their own scope — a SwiftUI
 * `ButtonStyle` closure parameter, a Compose interaction-source lambda
 * parameter — so the connector lowers it like any other reactive condition.
 * It is reserved: no other position binds it, so a style using it anywhere else
 * cannot compile, which is the intended failure.
 */
export const PRESSED_STATE_IDENT = '__pyPressed'

/** Whether a style value's condition tree references the press state. */
export function styleUsesPressedState(e: ExprIR): boolean {
  if (e.kind === 'identifier') return e.name === PRESSED_STATE_IDENT
  if (e.kind === 'ternary') {
    return (
      styleUsesPressedState(e.cond) ||
      styleUsesPressedState(e.then) ||
      styleUsesPressedState(e.otherwise)
    )
  }
  if (e.kind === 'unary') return styleUsesPressedState(e.argument)
  if (e.kind === 'binary' || e.kind === 'logical') {
    return styleUsesPressedState(e.left) || styleUsesPressedState(e.right)
  }
  return false
}

export function styleToNativeModifiers(
  styleValue: ExprIR,
  target: Target,
  tag: string,
  emitCond?: CondEmitter,
): StyleLowerResult {
  // STATIC — `style={{ … }}`
  if (styleValue.kind === 'object') {
    const lo = lowerObject(styleValue.fields, target)
    const warnings = collectWarnings(lo, tag)
    if (styleValue.spreads !== undefined && styleValue.spreads.length > 0) {
      warnings.unshift(
        `<${tag} style={…}>: a {...spread} inside an inline style is not lowered to native (dropped); only its explicit literal properties are.`,
      )
    }
    return { modifiers: emitStatic(lo, target), warnings, needsSizeClass: lo.needsSizeClass }
  }

  // DYNAMIC — `style={cond ? {A} : {B}}`, or a nested ternary whose every leaf is an object literal
  // (`style={a ? (b ? {…} : {…}) : {…}}`) — the shape a rocketstyle component with several dynamic dimensions
  // resolves to.
  if (styleValue.kind === 'ternary' && isStyleTree(styleValue)) {
    if (emitCond === undefined) {
      return {
        modifiers: [],
        warnings: [
          `<${tag} style={cond ? … : …}>: dynamic inline style is not lowerable in this position (dropped).`,
        ],
      }
    }
    return emitDynamic(styleValue, target, tag, emitCond)
  }

  return {
    modifiers: [],
    warnings: [
      `<${tag} style={…}>: only a static inline-style object literal, or a ternary whose branches are object literals or further such ternaries (style={cond ? {…} : {…}}), is lowered to native — this style value was dropped.`,
    ],
  }
}

function emitStatic(lo: LoweredObject, target: Target): string[] {
  const pad = emitPadding(lo.box, target)
  return ORDER[target]
    .map((slot) => {
      if (slot === 'padding') return pad
      if (slot === 'border') return emitBorder(lo.border, lo.radiusValue, target)
      if (slot === 'frameConstraints') return emitFrameConstraints(lo.frame, target)
      const s = lo.slots[slot]
      return s ? s.wrap(s.value) : undefined
    })
    .filter((m): m is string => m !== undefined)
}

/** True when `e` is an object literal, or a ternary whose branches are (recursively) object literals. */
function isStyleTree(node: ExprIR): boolean {
  const e = unparen(node)
  return e.kind === 'object' || (e.kind === 'ternary' && isStyleTree(e.then) && isStyleTree(e.otherwise))
}

/** A style decision tree with each leaf lowered and each condition rendered once. */
type LoweredTree =
  | { kind: 'leaf'; lo: LoweredObject }
  | { kind: 'node'; cond: string; then: LoweredTree; otherwise: LoweredTree }

function lowerTree(node: ExprIR, target: Target, emitCond: CondEmitter): LoweredTree {
  const e = unparen(node)
  if (e.kind === 'ternary') {
    return {
      kind: 'node',
      cond: emitCond(e.cond),
      then: lowerTree(e.then, target, emitCond),
      otherwise: lowerTree(e.otherwise, target, emitCond),
    }
  }
  return { kind: 'leaf', lo: lowerObject((e as Extract<ExprIR, { kind: 'object' }>).fields, target) }
}

function treeLeaves(t: LoweredTree): LoweredObject[] {
  return t.kind === 'leaf' ? [t.lo] : [...treeLeaves(t.then), ...treeLeaves(t.otherwise)]
}

/** One conditional value per leaf, nested like the tree — or undefined when any leaf has no value. */
function foldTree(t: LoweredTree, target: Target, pick: (lo: LoweredObject) => string | undefined): string | undefined {
  if (t.kind === 'leaf') return pick(t.lo)
  const a = foldTree(t.then, target, pick)
  const b = foldTree(t.otherwise, target, pick)
  return a !== undefined && b !== undefined ? condExpr(target, t.cond, a, b) : undefined
}

/** The four sides of a {@link PadBox}, in a fixed order. */
const PAD_SIDES = ['top', 'right', 'bottom', 'left'] as const

/**
 * {@link foldTree}, collapsed to the plain value when every leaf picks the same one: a property identical in both
 * branches (`borderWidth: 1` on a light and a dark card) needs no conditional, and the padding emit compares sides by
 * value to choose its shortest form.
 */
function foldSame(t: LoweredTree, target: Target, pick: (lo: LoweredObject) => string | undefined): string | undefined {
  const values = treeLeaves(t).map(pick)
  if (values[0] !== undefined && values.every((v) => v === values[0])) return values[0]

  return foldTree(t, target, pick)
}

/** A composite slot's dynamic emit: its modifier (undefined when nothing renders), and whether it fell back to the first branch. */
interface SlotFold {
  modifier: string | undefined
  asymmetric: boolean
}

/** The first branch's value, emitted statically: the fallback when a composite slot cannot fold. */
const staticFold = (modifier: string | undefined): SlotFold => ({ modifier, asymmetric: true })

/**
 * A complete border in EVERY leaf folds piecewise: the width, the colour and the shape's corner radius each become
 * one conditional value (`stroke(cond ? A : B, lineWidth: 1)` / `BorderStroke(1.dp, if (cond) A else B)`), so a
 * light/dark card keeps its hairline (#4346). A border in only some leaves is an "apply-or-not" modifier, still a
 * gap: the first branch's border is emitted statically and the property is warned.
 */
function foldBorder(tree: LoweredTree, leaves: LoweredObject[], target: Target): SlotFold | undefined {
  const complete = (lo: LoweredObject) => lo.border.width !== undefined && lo.border.color !== undefined
  if (!leaves.some(complete)) return undefined
  const first = leaves[0]!
  if (!leaves.every(complete)) return staticFold(emitBorder(first.border, first.radiusValue, target))
  const width = foldSame(tree, target, (lo) => String(lo.border.width))!
  const color = foldSame(tree, target, (lo) => lo.border.color)!
  const radius = foldSame(tree, target, (lo) => String(lo.radiusValue))!

  return { modifier: emitBorder({ width, color }, radius, target), asymmetric: false }
}

/** min/max constraints combine into one composite frame — a per-branch conditional isn't foldable in v1. */
function foldFrame(_tree: LoweredTree, leaves: LoweredObject[], target: Target): SlotFold | undefined {
  if (!leaves.some((lo) => Object.keys(lo.frame).length > 0)) return undefined

  return staticFold(emitFrameConstraints(leaves[0]!.frame, target))
}

/**
 * Every leaf sets the SAME sides → each side folds to one conditional value (a side equal in every leaf stays a plain
 * value), and the folded box takes the static emit's shape: `.padding(v)` when all four sides agree, the axis or
 * per-side form otherwise. Before, only an all-sides value folded, so a per-side box (`padding: '10px 14px'`) fell
 * back to the first branch even when both branches were identical (#4346). A box whose sides differ across branches
 * (one sets `padding`, another `paddingTop`) has no one conditional value per side, so it stays static and warned.
 */
function foldPadding(tree: LoweredTree, leaves: LoweredObject[], target: Target): SlotFold | undefined {
  if (!leaves.some((lo) => Object.keys(lo.box).length > 0)) return undefined
  const sidesOf = (lo: LoweredObject) => PAD_SIDES.filter((k) => lo.box[k] !== undefined)
  const first = leaves[0]!
  const shape = sidesOf(first).join(',')
  if (!leaves.every((lo) => sidesOf(lo).join(',') === shape)) return staticFold(emitPadding(first.box, target))
  const box: PadBox = {}
  for (const k of sidesOf(first)) box[k] = foldSame(tree, target, (lo) => String(lo.box[k]))!

  return { modifier: emitPadding(box, target), asymmetric: false }
}

/** The slots that are composite modifiers, each with the name its asymmetry warning uses. */
const COMPOSITE_FOLDS: Record<
  string,
  { name: string; fold: (tree: LoweredTree, leaves: LoweredObject[], target: Target) => SlotFold | undefined }
> = {
  border: { name: 'border', fold: foldBorder },
  frameConstraints: { name: 'minWidth/minHeight', fold: foldFrame },
  padding: { name: 'padding', fold: foldPadding },
}

function emitDynamic(styleValue: ExprIR, target: Target, tag: string, emitCond: CondEmitter): StyleLowerResult {
  const tree = lowerTree(styleValue, target, emitCond)
  const leaves = treeLeaves(tree)
  const warnings = leaves.flatMap((lo) => collectWarnings(lo, tag))
  const asymmetric: string[] = []
  const modifiers: string[] = []

  for (const slot of ORDER[target]) {
    const composite = COMPOSITE_FOLDS[slot]
    if (composite !== undefined) {
      const r = composite.fold(tree, leaves, target)
      if (r === undefined) continue
      if (r.modifier !== undefined) modifiers.push(r.modifier)
      if (r.asymmetric) asymmetric.push(composite.name)
      continue
    }
    const holder = leaves.find((lo) => lo.slots[slot] !== undefined)
    if (holder === undefined) continue
    const v = foldTree(tree, target, (lo) => lo.slots[slot]?.value)
    if (v !== undefined) {
      modifiers.push(holder.slots[slot]!.wrap(v))
    } else {
      // Present in only some branches — emit it statically (from the first
      // branch that has it) and warn; a conditional "apply-or-not" modifier is a v1 gap.
      const only = holder.slots[slot]!
      modifiers.push(only.wrap(only.value))
      asymmetric.push(slot)
    }
  }

  if (asymmetric.length > 0) {
    warnings.push(
      `<${tag} style={cond ? … : …}>: propert${asymmetric.length === 1 ? 'y' : 'ies'} [${[
        ...new Set(asymmetric),
      ].join(
        ', ',
      )}] differ in shape or exist in only one branch — a per-branch conditional was not foldable, so the first branch's value was emitted statically. Give both branches the same property with two literal values for a reactive flip.`,
    )
  }
  return { modifiers, warnings }
}

// ─── The text in a link ──────────────────────────────────────────────────────

/** What the text in an `<a>` takes from the style of the link. SwiftUI and Compose hand these down too, but not as modifiers of a box. */
const LINK_TEXT = ['color', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing'] as const
/** `alpha` is a part of the color that Compose hands down by itself. */
type LinkTextName = (typeof LINK_TEXT)[number] | 'alpha'
type JsxElement = Extract<ExprIR, { kind: 'jsx-element' }>
/** Each value as the target writes it, with its conditions. `isColorOpen`: a branch of them has no color. */
export type LinkText = Partial<Record<LinkTextName, string>> & { isColorOpen?: boolean }

/**
 * What stands in a branch that says nothing: the text keeps what it has. For the font of SwiftUI that is the one of the system, which
 * is the same as long as nothing around a link hands a font down. `swiftLinkText` does more for the color.
 */
const LINK_TEXT_KEPT: Record<Target, Record<LinkTextName, string>> = {
  swift: { color: 'nil', alpha: 'nil', fontSize: 'nil', fontWeight: 'nil', fontStyle: 'false', letterSpacing: '0' },
  kotlin: {
    color: 'LocalContentColor.current', alpha: 'LocalContentAlpha.current', fontSize: 'TextUnit.Unspecified', fontWeight: 'null', fontStyle: 'null',
    letterSpacing: 'TextUnit.Unspecified',
  },
}

/** A value as the target writes it, or `undefined` when it can't. */
function linkTextValue(name: LinkTextName, value: string | number, target: Target): string | undefined {
  const isSwift = target === 'swift'
  if (name === 'color') return parseCssColor(String(value), target) ?? undefined
  if (name === 'alpha') {
    const alpha = cssToRgba(String(value))?.[3]

    return alpha === undefined ? undefined : `${alpha}f`
  }
  if (name === 'fontWeight') return (isSwift ? SWIFT_WEIGHT : KOTLIN_WEIGHT)[String(value)]
  if (name === 'fontStyle') {
    if (value !== 'italic' && value !== 'normal') return undefined

    return isSwift ? String(value === 'italic') : `FontStyle.${value === 'italic' ? 'Italic' : 'Normal'}`
  }
  const points = parseDimension(value)
  if (points === null) return undefined
  if (!isSwift) return `${points}.sp`

  return name === 'fontSize' ? `.system(size: ${points})` : String(points)
}

/** The value of one property with its conditions. `isOpen`: a branch of them says nothing. */
interface LinkTextValue {
  readonly code: string
  readonly isOpen: boolean
}

/**
 * The value of one property, with the conditions of the style and of the property itself. `undefined`: it is not there. `null`: a
 * part of it can't be written.
 */
function foldLinkText(node: ExprIR, name: LinkTextName, target: Target, emitCond: CondEmitter): LinkTextValue | undefined | null {
  const e = unparen(node)
  if (e.kind === 'ternary') {
    const a = foldLinkText(e.then, name, target, emitCond)
    const b = foldLinkText(e.otherwise, name, target, emitCond)
    if (a === null || b === null) return null
    if (a?.code === b?.code) return a
    const kept: LinkTextValue = { code: LINK_TEXT_KEPT[target][name], isOpen: true }
    const [then, otherwise] = [a ?? kept, b ?? kept]

    return { code: condExpr(target, emitCond(e.cond), then.code, otherwise.code), isOpen: then.isOpen || otherwise.isOpen }
  }
  if (e.kind === 'object') {
    const field = e.fields.findLast((f) => f.name === (name === 'alpha' ? 'color' : name))

    return field && foldLinkText(field.value, name, target, emitCond)
  }
  if (e.kind !== 'literal' || typeof e.value === 'boolean') return null

  if (e.value === null) return undefined
  const code = linkTextValue(name, e.value, target)

  return code === undefined ? null : { code, isOpen: false }
}

/** The same style without some of its properties. */
function withoutNames(node: ExprIR, names: ReadonlySet<string>): ExprIR {
  const e = unparen(node)
  if (e.kind === 'ternary') return { ...e, then: withoutNames(e.then, names), otherwise: withoutNames(e.otherwise, names) }

  return e.kind === 'object' ? { ...e, fields: e.fields.filter((f) => !names.has(f.name)) } : e
}

/**
 * What the text in a link inherits from its style, and the link without it: `box`. A value that can't be written stays in the
 * style of the box, and is named there.
 */
export function linkText(link: JsxElement, target: Target, emitCond: CondEmitter): { text: LinkText; box: JsxElement } {
  const text: LinkText = {}
  const style = link.attrs.find((a) => a.kind === 'attr' && a.name === 'style')
  if (style?.kind !== 'attr' || !isStyleTree(style.value)) return { text, box: link }
  const names = new Set<string>()
  for (const name of LINK_TEXT) {
    const value = foldLinkText(style.value, name, target, emitCond)
    if (!value) continue
    names.add(name)
    text[name] = value.code
    if (name === 'color' && value.isOpen) text.isColorOpen = true
  }
  const alpha = foldLinkText(style.value, 'alpha', target, emitCond)
  if (text.color && alpha) text.alpha = alpha.code
  const rest = { ...style, value: withoutNames(style.value, names) }

  return { text, box: { ...link, attrs: link.attrs.map((a) => (a === style ? rest : a)) } }
}

/**
 * SwiftUI: modifiers of the link. They stand in the environment, so a text in it with its own font or color keeps that. `inside`
 * are modifiers of what the link holds.
 */
export function swiftLinkText(text: LinkText): { inside: string; around: string } {
  // A side without a color has the one that the link gives its text: the tint on an iPhone, or the color from around the link.
  // That is the first level of the style in the link. Around the link it is black there, and `.foregroundColor(nil)` loses the
  // color from around the link.
  const inside = text.isColorOpen ? `.foregroundStyle(${text.color}.map { AnyShapeStyle($0) } ?? AnyShapeStyle(HierarchicalShapeStyle.primary))` : ''
  const around = [
    !text.isColorOpen && text.color && `.foregroundColor(${text.color})`,
    text.fontSize && `.font(${text.fontSize})`,
    text.fontWeight && `.fontWeight(${text.fontWeight})`,
    text.fontStyle && `.italic(${text.fontStyle})`,
    text.letterSpacing && `.tracking(${text.letterSpacing})`,
  ]
    .filter(Boolean)
    .join('')

  return { inside, around }
}

/**
 * Compose: what goes around the box of the link. A `Text` and an `Icon` without a color of their own draw the color of the content
 * with the alpha of the content.
 */
export function kotlinLinkText(text: LinkText): string[] {
  const font = (['fontSize', 'fontWeight', 'fontStyle', 'letterSpacing'] as const).flatMap((name) => (text[name] ? [`${name} = ${text[name]}`] : []))

  return [
    ...(text.color ? [`CompositionLocalProvider(LocalContentColor provides ${text.color}, LocalContentAlpha provides ${text.alpha})`] : []),
    // The full name: an app may have a `TextStyle` of its own.
    ...(font.length > 0 ? [`ProvideTextStyle(androidx.compose.ui.text.TextStyle(${font.join(', ')}))`] : []),
  ]
}
