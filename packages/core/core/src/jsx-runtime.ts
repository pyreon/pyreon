/// <reference lib="dom" />
/**
 * JSX automatic runtime.
 *
 * When tsconfig has `"jsxImportSource": "@pyreon/core"`, the TS/bundler compiler
 * rewrites JSX to imports from this file automatically:
 *   <div class="x" />  →  jsx("div", { class: "x" })
 *
 * The triple-slash reference above makes this file self-declare its DOM-lib
 * dependency. Without it, any consumer whose tsconfig has `lib: ["ESNext"]`
 * (no DOM) — e.g. backend-only packages like @pyreon/cli — fails to typecheck
 * once `@pyreon/core` becomes resolvable from their dependency graph (e.g. via
 * a transitive devDep), because tsc auto-resolves jsxImportSource and pulls
 * jsx-runtime.ts into the consumer's compilation unit.
 */
import { Fragment, h } from './h'
import type { Ref, RefProp } from './ref'
import type { ClassValue } from './style'
import type { ComponentFn, Props, VNode, VNodeChild } from './types'

export { Fragment }
// TypeScript names the return type of a component by this path when it writes
// declarations and nothing in the project imports `@pyreon/core` itself.
export type { VNode }

export function jsx(
  type: string | ComponentFn | symbol,
  props: Props & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode {
  // Build the destructured props object by copying own property
  // DESCRIPTORS, not values. Compiler-emitted reactive props (`_rp(() =>
  // signal())` wrappers converted to getter properties by
  // `makeReactiveProps` in mount.ts) MUST survive the destructure with
  // their getters intact. A plain `{ children, ...rest } = props`
  // destructure fires every getter on `props` and stores the resolved
  // value, breaking signal-driven reactivity for any downstream
  // consumer that reads `props.x` in a tracking scope.
  //
  // Fast path: if `props` has no own property descriptors with `get`
  // accessors, a value copy is exact. This is the 99% case — only framework
  // wrappers (rocketstyle attrs HOC, Wrapper, styled) and direct signal props
  // produce getter-shaped descriptors (those go to `jsxSlow`).
  //
  // ZERO-COPY path, checked FIRST: when the element has no `children` and no
  // `key`, both paths below reduce to "hand `props` through unchanged" — the
  // value-copy branch copies every data property, and the descriptor branch
  // re-defines every descriptor. Neither adds or removes a key, so the copy is
  // pure overhead and the ORIGINAL object is exactly what they would produce.
  // Passing it straight to `h()` skips `Object.getOwnPropertyDescriptors`
  // (which allocates one descriptor object PER KEY, plus the container) and the
  // rest-spread, and it preserves getter-shaped reactive props by construction
  // because nothing is ever read.
  //
  // Covers the dominant childless shapes: `<Comp prop={x} />`, `<img src=… />`,
  // `<input value=… />`, `<Icon name=… />`. Elements WITH children still take
  // the paths below, where `children` genuinely has to move between `props` and
  // the VNode's child list depending on component-vs-element.
  //
  // `'children' in props` is a prototype-chain check, which is what we want:
  // a `children` inherited from a props object's prototype must still be
  // treated as present rather than silently dropped.
  if (key == null && !('children' in props)) return h(type, props)

  // Single pass over the OWN string keys, one descriptor at a time. The
  // previous shape (`Object.getOwnPropertyDescriptors` for the getter scan,
  // then a `{ children, ...rest }` rest-destructure) measured ~390 ns per call
  // on Node 26 for an ordinary `<li>`/`<span>`/`<Link>` — the bulk descriptor
  // map and the excluded-key rest copy are both slow paths in V8 — against
  // ~95 ns for this loop (scratch micro-bench, 4 JSX shapes). It was ~57% of
  // a zero SSR request rendering a 100-row list (one `jsx` per element and
  // component the template compiler does not reach).
  //
  // The loop only ever takes the copy it can prove is identical to the rest-
  // destructure: every key an own, ENUMERABLE DATA property, no symbol keys,
  // no own `__proto__`. Anything else — a getter (reactive prop), a non-
  // enumerable key, a symbol — hands the whole call to `jsxSlow`, which is
  // the previous implementation verbatim, so those shapes keep their exact
  // semantics.
  const names = Object.getOwnPropertyNames(props)
  if (Object.getOwnPropertySymbols(props).length !== 0) return jsxSlow(type, props, key)
  const children = props.children
  const out: Record<string, unknown> = {}
  for (let i = 0; i < names.length; i++) {
    const k = names[i]!
    if (k === 'children') continue
    const d = Object.getOwnPropertyDescriptor(props, k)!
    if (d.get !== undefined || d.set !== undefined || d.enumerable !== true || k === '__proto__') {
      return jsxSlow(type, props, key)
    }
    out[k] = d.value
  }
  if (key != null) out.key = key
  if (typeof type === 'function') {
    if (children !== undefined) out.children = children
    return h(type, out as Props)
  }
  if (children === undefined) return h(type, out as Props)
  if (Array.isArray(children)) return h(type, out as Props, ...(children as VNodeChild[]))
  return h(type, out as Props, children as VNodeChild)
}

/**
 * The general copy: getter-preserving (reactive props survive), symbol- and
 * non-enumerable-aware. Only reached for the shapes `jsx`'s single-pass loop
 * declines; kept byte-for-byte the pre-fast-path implementation.
 */
function jsxSlow(
  type: string | ComponentFn | symbol,
  props: Props & { children?: VNodeChild | VNodeChild[] },
  key?: string | number | null,
): VNode {
  const descriptors = Object.getOwnPropertyDescriptors(props)
  let hasGetter = false
  for (const k in descriptors) {
    if (descriptors[k]!.get) {
      hasGetter = true
      break
    }
  }
  const children = props.children

  if (!hasGetter) {
    const { children: _ignored, ...rest } = props
    const propsWithKey = (key != null ? { ...rest, key } : rest) as Props
    if (typeof type === 'function') {
      const componentProps = children !== undefined ? { ...propsWithKey, children } : propsWithKey
      return h(type, componentProps)
    }
    const childArray = children === undefined ? [] : Array.isArray(children) ? children : [children]
    return h(type, propsWithKey, ...(childArray as VNodeChild[]))
  }

  // At least one getter descriptor present — preserve descriptors during the
  // destructure.
  const propsWithKey: Record<string, unknown> = {}
  for (const k in descriptors) {
    if (k === 'children') continue
    Object.defineProperty(propsWithKey, k, descriptors[k]!)
  }
  if (key != null) propsWithKey.key = key as unknown

  if (typeof type === 'function') {
    if (children !== undefined) propsWithKey.children = children
    return h(type, propsWithKey as Props)
  }

  const childArray = children === undefined ? [] : Array.isArray(children) ? children : [children]
  return h(type, propsWithKey as Props, ...(childArray as VNodeChild[]))
}

// jsxs is called when there are multiple static children — same signature
export const jsxs = jsx

// ─── JSX types ────────────────────────────────────────────────────────────────

type Booleanish = boolean | 'true' | 'false'
type HiddenValue = boolean | 'until-found' | 'hidden' | ''

/**
 * An attribute with a dash in its name. It also takes a function that reads
 * signals, and `null` or `false` for no attribute: `marker-end={selected && 'url(#arrow)'}`.
 */
type DashedAttribute<T> = T | (() => T | null | false | undefined) | null | false | undefined

/**
 * Known WAI-ARIA 1.2 `role` tokens — gives `role="…"` autocomplete and
 * catches typos (`role="buton"`). The `(string & {})` member keeps the type
 * OPEN: any string is still accepted (custom/abstract roles, future tokens,
 * `role={dynamicString}`), so this is a non-breaking DX refinement, not a
 * restriction.
 */
export type AriaRole =
  | 'alert'
  | 'alertdialog'
  | 'application'
  | 'article'
  | 'banner'
  | 'button'
  | 'cell'
  | 'checkbox'
  | 'columnheader'
  | 'combobox'
  | 'complementary'
  | 'contentinfo'
  | 'definition'
  | 'dialog'
  | 'directory'
  | 'document'
  | 'feed'
  | 'figure'
  | 'form'
  | 'grid'
  | 'gridcell'
  | 'group'
  | 'heading'
  | 'img'
  | 'link'
  | 'list'
  | 'listbox'
  | 'listitem'
  | 'log'
  | 'main'
  | 'marquee'
  | 'math'
  | 'menu'
  | 'menubar'
  | 'menuitem'
  | 'menuitemcheckbox'
  | 'menuitemradio'
  | 'meter'
  | 'navigation'
  | 'none'
  | 'note'
  | 'option'
  | 'presentation'
  | 'progressbar'
  | 'radio'
  | 'radiogroup'
  | 'region'
  | 'row'
  | 'rowgroup'
  | 'rowheader'
  | 'scrollbar'
  | 'search'
  | 'searchbox'
  | 'separator'
  | 'slider'
  | 'spinbutton'
  | 'status'
  | 'switch'
  | 'tab'
  | 'table'
  | 'tablist'
  | 'tabpanel'
  | 'term'
  | 'textbox'
  | 'timer'
  | 'toolbar'
  | 'tooltip'
  | 'tree'
  | 'treegrid'
  | 'treeitem'
  // oxlint-disable-next-line typescript/no-empty-object-type -- `(string & {})` keeps the union OPEN (any string) while preserving literal autocomplete; the standard "string-literal-union with autocomplete" idiom.
  | (string & {})

/** Names with a prefix that TypeScript's list of styles does not have. */
type PrefixedStyle =
  | `Webkit${'AppRegion' | 'BackdropFilter' | 'BoxDecorationBreak' | 'BoxReflect' | 'ClipPath' | 'FontSmoothing' | 'Hyphens' | 'InitialLetter' | 'LineBreak' | 'OverflowScrolling' | 'PrintColorAdjust' | 'TapHighlightColor' | 'TextDecoration' | 'TextDecorationColor' | 'TextDecorationLine' | 'TextDecorationStyle' | 'TextEmphasis' | 'TextSecurity' | 'TextUnderlinePosition' | 'TouchCallout' | 'UserDrag' | 'UserModify' | 'WritingMode'}`
  | `Moz${'Animation' | 'Appearance' | 'BackfaceVisibility' | 'BoxShadow' | 'BoxSizing' | 'FontFeatureSettings' | 'Hyphens' | 'OsxFontSmoothing' | 'TabSize' | 'TextSizeAdjust' | 'Transform' | 'TransformOrigin' | 'Transition' | 'UserSelect'}`
  | `ms${'Flex' | 'FlexAlign' | 'FlexDirection' | 'FlexPack' | 'FlexWrap' | 'GridColumn' | 'GridColumns' | 'GridRow' | 'GridRows' | 'HighContrastAdjust' | 'Hyphens' | 'OverflowStyle' | 'TextSizeAdjust' | 'TouchAction' | 'Transform' | 'TransformOrigin' | 'Transition' | 'UserSelect'}`

/** A style is written with a dash for each capital, so the browser's `webkitLineClamp` has to start with one. */
type StyleName<K> = K extends `webkit${infer Name}` ? `Webkit${Name}` : K

/** What a condition gives when a style is not set: `on() && 'red'`, `on() ? 'red' : null`. `true` is a mistake. */
type Unset = false | null | undefined

export type CSSProperties = {
  [K in keyof CSSStyleDeclaration as StyleName<K>]?: string | number | Unset
} & { [K in PrefixedStyle]?: string | number | Unset } & {
  /** A custom property, read with `var(--name)`. */
  [name: `--${string}`]: string | number | Unset
}

export type StyleValue = string | CSSProperties | Unset

/** Event with typed currentTarget — used in element-specific event handlers. */
export type TargetedEvent<T extends Element, E extends Event = Event> = E & {
  readonly currentTarget: T
}

// ─── React-style event type aliases ──────────────────────────────────────────
// These exist purely to ease migration from React/Preact. Each is a
// `TargetedEvent<T>` constrained to a specific DOM Event subtype.
// Prefer the DOM-native names (`Event`, `SubmitEvent`, `KeyboardEvent`, etc.)
// in new code — these aliases are a compat affordance, not the canonical
// Pyreon convention.

/** Generic input change — fires on every value change on inputs/textareas/selects. */
export type ChangeEvent<T extends Element = HTMLElement> = TargetedEvent<T, Event>

/** Form submission — `<form onSubmit={(e: FormEvent<HTMLFormElement>) => …}>`. */
export type FormEvent<T extends Element = HTMLElement> = TargetedEvent<T, SubmitEvent>

/** Focus / blur events. */
export type FocusEvent<T extends Element = HTMLElement> = TargetedEvent<T, globalThis.FocusEvent>

/** Keyboard events — `onKeyDown` / `onKeyUp` / `onKeyPress`. */
export type KeyboardEvent<T extends Element = HTMLElement> = TargetedEvent<T, globalThis.KeyboardEvent>

/** Mouse events — `onClick` / `onMouseEnter` / etc. */
export type MouseEvent<T extends Element = HTMLElement> = TargetedEvent<T, globalThis.MouseEvent>

/** Pointer events — `onPointerDown` / `onPointerMove` / etc. */
export type PointerEvent<T extends Element = HTMLElement> = TargetedEvent<T, globalThis.PointerEvent>

/** Drag-and-drop events — `onDragStart` / `onDragOver` / `onDrop` / etc. */
export type DragEvent<T extends Element = HTMLElement> = TargetedEvent<T, globalThis.DragEvent>

/** Touch events. */
export type TouchEvent<T extends Element = HTMLElement> = TargetedEvent<T, globalThis.TouchEvent>

/** Clipboard events — `onCopy` / `onPaste` / `onCut`. */
export type ClipboardEvent<T extends Element = HTMLElement> = TargetedEvent<T, globalThis.ClipboardEvent>

/** Wheel events — `onWheel`. */
export type WheelEvent<T extends Element = HTMLElement> = TargetedEvent<T, globalThis.WheelEvent>

/**
 * Common HTML attributes accepted by all Pyreon elements.
 *
 * Every attribute is typed in the spelling of the HTML standard (`tabindex`,
 * `autocomplete`, `readonly`). The camelCase spelling (`tabIndex`) means the
 * same. `jsx-attribute-names.types.test.ts` in `@pyreon/test-utils` compares
 * these types with the standard's own list, so a missing name fails `typecheck`.
 */
export interface PyreonHTMLAttributes<E extends Element = HTMLElement> {
  // Identity
  id?: string | (() => string) | undefined
  class?: ClassValue | (() => ClassValue) | undefined
  className?: ClassValue | (() => ClassValue) | undefined
  style?: StyleValue | (() => StyleValue) | undefined
  // Accessible
  role?: AriaRole | (() => AriaRole | undefined) | undefined
  tabindex?: number | (() => number) | undefined
  /** Same as `tabindex`. */
  tabIndex?: PyreonHTMLAttributes<E>['tabindex']
  title?: string | (() => string) | undefined
  lang?: string | undefined
  dir?: 'ltr' | 'rtl' | 'auto' | undefined
  /** `until-found`: hidden, but the browser's page search finds and shows it. */
  hidden?: HiddenValue | (() => HiddenValue) | undefined
  draggable?: Booleanish | undefined
  contenteditable?: Booleanish | 'inherit' | 'plaintext-only' | '' | undefined
  /** Same as `contenteditable`. */
  contentEditable?: PyreonHTMLAttributes<E>['contenteditable']
  spellcheck?: Booleanish | '' | undefined
  /** Same as `spellcheck`. */
  spellCheck?: PyreonHTMLAttributes<E>['spellcheck']
  autocapitalize?: 'off' | 'none' | 'on' | 'sentences' | 'words' | 'characters' | undefined
  /** Same as `autocapitalize`. */
  autoCapitalize?: PyreonHTMLAttributes<E>['autocapitalize']
  translate?: 'yes' | 'no' | '' | undefined
  /** Whether the browser may correct what the user types. */
  autocorrect?: 'on' | 'off' | '' | undefined
  /** Whether the browser may offer to continue the user's text. */
  writingsuggestions?: 'true' | 'false' | '' | undefined
  /** Moves the level of the headings inside down by this number, 0 to 8. */
  headingoffset?: number | undefined
  /** Stops an outer `headingoffset` at this element. */
  headingreset?: boolean | undefined
  /** The parser leaves the element without a custom element registry. */
  customelementregistry?: boolean | undefined
  enterkeyhint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send' | undefined
  /** Same as `enterkeyhint`. */
  enterKeyHint?: PyreonHTMLAttributes<E>['enterkeyhint']
  inputmode?:
    | 'none'
    | 'text'
    | 'decimal'
    | 'numeric'
    | 'tel'
    | 'search'
    | 'email'
    | 'url'
    | undefined
  /** Same as `inputmode`. */
  inputMode?: PyreonHTMLAttributes<E>['inputmode']
  is?: string | undefined
  slot?: string | undefined
  part?: string | undefined
  /** `<div popover>` is the same as `popover="auto"`. */
  popover?: boolean | 'auto' | 'manual' | 'hint' | '' | undefined
  popovertarget?: string | undefined
  /** Same as `popovertarget`. */
  popoverTarget?: PyreonHTMLAttributes<E>['popovertarget']
  popovertargetaction?: 'toggle' | 'show' | 'hide' | undefined
  /** Same as `popovertargetaction`. */
  popoverTargetAction?: PyreonHTMLAttributes<E>['popovertargetaction']
  inert?: boolean | undefined
  /** Keyboard shortcut hint for the element (`accesskey`). */
  accesskey?: string | undefined
  /** Same as `accesskey`. */
  accessKey?: PyreonHTMLAttributes<E>['accesskey']
  /** Focus the element when the page or dialog opens. A global attribute in HTML. */
  autofocus?: boolean | undefined
  /** Same as `autofocus`. */
  autoFocus?: PyreonHTMLAttributes<E>['autofocus']
  /** Cryptographic nonce matched against a CSP `script-src`/`style-src` source. */
  nonce?: string | undefined
  // Microdata
  itemscope?: boolean | undefined
  /** Same as `itemscope`. */
  itemScope?: PyreonHTMLAttributes<E>['itemscope']
  itemtype?: string | undefined
  /** Same as `itemtype`. */
  itemType?: PyreonHTMLAttributes<E>['itemtype']
  itemprop?: string | undefined
  /** Same as `itemprop`. */
  itemProp?: PyreonHTMLAttributes<E>['itemprop']
  itemid?: string | undefined
  /** Same as `itemid`. */
  itemId?: PyreonHTMLAttributes<E>['itemid']
  itemref?: string | undefined
  /** Same as `itemref`. */
  itemRef?: PyreonHTMLAttributes<E>['itemref']
  // ARIA
  'aria-label'?: string | (() => string | undefined) | undefined
  'aria-hidden'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-disabled'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-expanded'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-selected'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-checked'?: Booleanish | 'mixed' | (() => Booleanish | 'mixed' | undefined) | undefined
  'aria-current'?:
    | Booleanish
    | 'page'
    | 'step'
    | 'location'
    | 'date'
    | 'time'
    | (() => Booleanish | 'page' | 'step' | 'location' | 'date' | 'time' | undefined)
    | undefined
  'aria-live'?: 'off' | 'assertive' | 'polite' | (() => 'off' | 'assertive' | 'polite' | undefined) | undefined
  'aria-atomic'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-busy'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-controls'?: string | (() => string | undefined) | undefined
  'aria-describedby'?: string | (() => string | undefined) | undefined
  'aria-labelledby'?: string | (() => string | undefined) | undefined
  'aria-placeholder'?: string | (() => string | undefined) | undefined
  'aria-required'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-invalid'?:
    | Booleanish
    | 'grammar'
    | 'spelling'
    | (() => Booleanish | 'grammar' | 'spelling' | undefined)
    | undefined
  'aria-valuemin'?: number | (() => number | undefined) | undefined
  'aria-valuemax'?: number | (() => number | undefined) | undefined
  'aria-valuenow'?: number | (() => number | undefined) | undefined
  'aria-valuetext'?: string | (() => string | undefined) | undefined
  'aria-haspopup'?: Booleanish | 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog' | (() => Booleanish | 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog' | undefined) | undefined
  'aria-posinset'?: number | (() => number | undefined) | undefined
  'aria-setsize'?: number | (() => number | undefined) | undefined
  'aria-level'?: number | (() => number | undefined) | undefined
  'aria-multiline'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-multiselectable'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-orientation'?: 'horizontal' | 'vertical' | (() => 'horizontal' | 'vertical' | undefined) | undefined
  'aria-readonly'?: Booleanish | (() => Booleanish | undefined) | undefined
  'aria-sort'?: 'none' | 'ascending' | 'descending' | 'other' | (() => 'none' | 'ascending' | 'descending' | 'other' | undefined) | undefined
  'aria-autocomplete'?: 'none' | 'inline' | 'list' | 'both' | (() => 'none' | 'inline' | 'list' | 'both' | undefined) | undefined
  'aria-colcount'?: number | (() => number | undefined) | undefined
  'aria-colindex'?: number | (() => number | undefined) | undefined
  'aria-colspan'?: number | (() => number | undefined) | undefined
  'aria-rowcount'?: number | (() => number | undefined) | undefined
  'aria-rowindex'?: number | (() => number | undefined) | undefined
  'aria-rowspan'?: number | (() => number | undefined) | undefined
  // DOM lifecycle ref — object ref or callback ref
  ref?: RefProp<E> | undefined
  // Key for list reconciliation
  key?: string | number | undefined
  // Children — allows null, undefined, boolean in JSX children positions
  children?: VNodeChild | VNodeChild[]
  // innerHTML
  innerHTML?: string | undefined
  dangerouslySetInnerHTML?: { __html: string } | undefined
  // Events — typed currentTarget via generic E
  onClick?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onDblClick?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  /** Same as `onDblClick`. */
  onDoubleClick?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onMouseDown?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onMouseUp?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onMouseEnter?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onMouseLeave?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onMouseMove?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onMouseOver?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onMouseOut?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onContextMenu?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onKeyDown?: ((e: TargetedEvent<E, KeyboardEvent>) => void) | undefined
  onKeyUp?: ((e: TargetedEvent<E, KeyboardEvent>) => void) | undefined
  onKeyPress?: ((e: TargetedEvent<E, KeyboardEvent>) => void) | undefined
  onFocus?: ((e: TargetedEvent<E, FocusEvent>) => void) | undefined
  onBlur?: ((e: TargetedEvent<E, FocusEvent>) => void) | undefined
  // `focusin`/`focusout` are the BUBBLING focus events (unlike `focus`/`blur`),
  // so a handler on a container fires when focus moves to/from any descendant —
  // e.g. pausing a toast region's auto-dismiss when a keyboard user tabs into it.
  onFocusIn?: ((e: TargetedEvent<E, FocusEvent>) => void) | undefined
  onFocusOut?: ((e: TargetedEvent<E, FocusEvent>) => void) | undefined
  onChange?: ((e: TargetedEvent<E>) => void) | undefined
  onInput?: ((e: TargetedEvent<E, InputEvent>) => void) | undefined
  onBeforeInput?: ((e: TargetedEvent<E, InputEvent>) => void) | undefined
  onSubmit?: ((e: TargetedEvent<E, SubmitEvent>) => void) | undefined
  onReset?: ((e: TargetedEvent<E>) => void) | undefined
  onInvalid?: ((e: TargetedEvent<E>) => void) | undefined
  onScroll?: ((e: TargetedEvent<E>) => void) | undefined
  onWheel?: ((e: TargetedEvent<E, WheelEvent>) => void) | undefined
  onResize?: ((e: TargetedEvent<E>) => void) | undefined
  onDragStart?: ((e: TargetedEvent<E, DragEvent>) => void) | undefined
  onDragEnd?: ((e: TargetedEvent<E, DragEvent>) => void) | undefined
  onDragOver?: ((e: TargetedEvent<E, DragEvent>) => void) | undefined
  onDragEnter?: ((e: TargetedEvent<E, DragEvent>) => void) | undefined
  onDragLeave?: ((e: TargetedEvent<E, DragEvent>) => void) | undefined
  onDrop?: ((e: TargetedEvent<E, DragEvent>) => void) | undefined
  onTouchStart?: ((e: TargetedEvent<E, TouchEvent>) => void) | undefined
  onTouchEnd?: ((e: TargetedEvent<E, TouchEvent>) => void) | undefined
  onTouchMove?: ((e: TargetedEvent<E, TouchEvent>) => void) | undefined
  onPointerDown?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onPointerUp?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onPointerMove?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onPointerEnter?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onPointerLeave?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onPointerCancel?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onPointerOver?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onPointerOut?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onTransitionEnd?: ((e: TargetedEvent<E, TransitionEvent>) => void) | undefined
  onAnimationStart?: ((e: TargetedEvent<E, AnimationEvent>) => void) | undefined
  onAnimationEnd?: ((e: TargetedEvent<E, AnimationEvent>) => void) | undefined
  onAnimationIteration?: ((e: TargetedEvent<E, AnimationEvent>) => void) | undefined
  onAnimationCancel?: ((e: TargetedEvent<E, AnimationEvent>) => void) | undefined
  onToggle?: ((e: TargetedEvent<E, ToggleEvent>) => void) | undefined
  onLoad?: ((e: TargetedEvent<E>) => void) | undefined
  onError?: ((e: TargetedEvent<E>) => void) | undefined
  onAbort?: ((e: TargetedEvent<E>) => void) | undefined
  onSelect?: ((e: TargetedEvent<E>) => void) | undefined
  onCopy?: ((e: TargetedEvent<E, ClipboardEvent>) => void) | undefined
  onCut?: ((e: TargetedEvent<E, ClipboardEvent>) => void) | undefined
  onPaste?: ((e: TargetedEvent<E, ClipboardEvent>) => void) | undefined
  onAuxClick?: ((e: TargetedEvent<E, MouseEvent>) => void) | undefined
  onDrag?: ((e: TargetedEvent<E, DragEvent>) => void) | undefined
  onTouchCancel?: ((e: TargetedEvent<E, TouchEvent>) => void) | undefined
  onGotPointerCapture?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onLostPointerCapture?: ((e: TargetedEvent<E, PointerEvent>) => void) | undefined
  onScrollEnd?: ((e: TargetedEvent<E>) => void) | undefined
  // A `<details>`, a popover or a `<dialog>` that is about to open or close; `onToggle` runs after it.
  onBeforeToggle?: ((e: TargetedEvent<E, ToggleEvent>) => void) | undefined
  /** Fired before the browser shows an element with `hidden="until-found"`, because a search on the page found it. */
  onBeforeMatch?: ((e: TargetedEvent<E>) => void) | undefined
  // Text that an input method (Chinese, Japanese, an accent) puts together over several keys
  onCompositionStart?: ((e: TargetedEvent<E, CompositionEvent>) => void) | undefined
  onCompositionUpdate?: ((e: TargetedEvent<E, CompositionEvent>) => void) | undefined
  onCompositionEnd?: ((e: TargetedEvent<E, CompositionEvent>) => void) | undefined
  onTransitionRun?: ((e: TargetedEvent<E, TransitionEvent>) => void) | undefined
  onTransitionStart?: ((e: TargetedEvent<E, TransitionEvent>) => void) | undefined
  onTransitionCancel?: ((e: TargetedEvent<E, TransitionEvent>) => void) | undefined
  // `<video>` and `<audio>`
  onPlay?: ((e: TargetedEvent<E>) => void) | undefined
  onPlaying?: ((e: TargetedEvent<E>) => void) | undefined
  onPause?: ((e: TargetedEvent<E>) => void) | undefined
  onEnded?: ((e: TargetedEvent<E>) => void) | undefined
  onWaiting?: ((e: TargetedEvent<E>) => void) | undefined
  onTimeUpdate?: ((e: TargetedEvent<E>) => void) | undefined
  onDurationChange?: ((e: TargetedEvent<E>) => void) | undefined
  onRateChange?: ((e: TargetedEvent<E>) => void) | undefined
  onVolumeChange?: ((e: TargetedEvent<E>) => void) | undefined
  onSeeking?: ((e: TargetedEvent<E>) => void) | undefined
  onSeeked?: ((e: TargetedEvent<E>) => void) | undefined
  onLoadStart?: ((e: TargetedEvent<E>) => void) | undefined
  onLoadedMetadata?: ((e: TargetedEvent<E>) => void) | undefined
  onLoadedData?: ((e: TargetedEvent<E>) => void) | undefined
  onCanPlay?: ((e: TargetedEvent<E>) => void) | undefined
  onCanPlayThrough?: ((e: TargetedEvent<E>) => void) | undefined
  onProgress?: ((e: TargetedEvent<E>) => void) | undefined
  onSuspend?: ((e: TargetedEvent<E>) => void) | undefined
  onStalled?: ((e: TargetedEvent<E>) => void) | undefined
  onEmptied?: ((e: TargetedEvent<E>) => void) | undefined
  onEncrypted?: ((e: TargetedEvent<E, MediaEncryptedEvent>) => void) | undefined
  onWaitingForKey?: ((e: TargetedEvent<E>) => void) | undefined
  // data-* and aria-* catch-all (typed attributes above catch typos)
  [key: `data-${string}`]: unknown
  [key: `aria-${string}`]: unknown
}

/** Attributes specific to form inputs */
export interface InputAttributes extends PyreonHTMLAttributes<HTMLInputElement> {
  type?: string | (() => string) | undefined
  value?: string | number | (() => string | number) | undefined
  defaultValue?: string | number | undefined
  checked?: boolean | (() => boolean) | undefined
  defaultChecked?: boolean | undefined
  indeterminate?: boolean | (() => boolean) | undefined
  placeholder?: string | (() => string) | undefined
  disabled?: boolean | (() => boolean) | undefined
  // `readOnly` is paired with `disabled` semantically — both accept a
  // reactive callable so consumers can spread `useForm.register()`'s
  // return value (which produces `readOnly: Accessor<boolean>`) directly
  // onto `<input>` / `<textarea>` without losing reactivity.
  readonly?: boolean | (() => boolean) | undefined
  /** Same as `readonly`. */
  readOnly?: InputAttributes['readonly']
  required?: boolean | (() => boolean) | undefined
  min?: string | number | undefined
  max?: string | number | undefined
  step?: string | number | undefined
  minlength?: number | undefined
  /** Same as `minlength`. */
  minLength?: InputAttributes['minlength']
  maxlength?: number | undefined
  /** Same as `maxlength`. */
  maxLength?: InputAttributes['maxlength']
  pattern?: string | undefined
  multiple?: boolean | undefined
  /** `type="file"`: the user picks a folder and gets all files in it. */
  webkitdirectory?: boolean | undefined
  name?: string | (() => string | undefined) | undefined
  accept?: string | undefined
  autocomplete?: string | undefined
  /** Same as `autocomplete`. */
  autoComplete?: InputAttributes['autocomplete']
  autoFocus?: boolean | undefined
  capture?: 'user' | 'environment' | string | undefined
  form?: string | undefined
  formaction?: string | undefined
  /** Same as `formaction`. */
  formAction?: InputAttributes['formaction']
  formenctype?: string | undefined
  /** Same as `formenctype`. */
  formEncType?: InputAttributes['formenctype']
  formmethod?: string | undefined
  /** Same as `formmethod`. */
  formMethod?: InputAttributes['formmethod']
  formnovalidate?: boolean | undefined
  /** Same as `formnovalidate`. */
  formNoValidate?: InputAttributes['formnovalidate']
  formtarget?: string | undefined
  /** Same as `formtarget`. */
  formTarget?: InputAttributes['formtarget']
  /** Submits the text direction under this name alongside the value. */
  dirname?: string | undefined
  /** Same as `dirname`. */
  dirName?: InputAttributes['dirname']
  list?: string | undefined
  size?: number | undefined
  src?: string | (() => string) | undefined
  alt?: string | (() => string) | undefined
  width?: number | string | undefined
  height?: number | string | undefined
  /** `type="color"`: the user can set the transparency. */
  alpha?: boolean | undefined
  /** `type="color"`: the colour space of the value. */
  colorspace?: 'limited-srgb' | 'display-p3' | undefined
  /** `type="checkbox"`: shown as a switch. */
  switch?: boolean | undefined
  /**
   * `type="file"`: the user closed the file picker, or picked the same files again. It bubbles, so a `<dialog>` around
   * the input hears it in its own `onCancel`.
   */
  onCancel?: ((e: TargetedEvent<HTMLInputElement>) => void) | undefined
}

export interface AnchorAttributes extends PyreonHTMLAttributes<HTMLAnchorElement> {
  href?: string | (() => string) | undefined
  hreflang?: string | undefined
  ping?: string | undefined
  referrerpolicy?: string | undefined
  /** Same as `referrerpolicy`. */
  referrerPolicy?: AnchorAttributes['referrerpolicy']
  target?: '_blank' | '_self' | '_parent' | '_top' | string | undefined
  rel?: string | undefined
  download?: string | boolean | undefined
  /** MIME type of the linked resource, e.g. `application/rss+xml` for a feed. */
  type?: string | undefined
}

export interface ButtonAttributes extends PyreonHTMLAttributes<HTMLButtonElement> {
  type?: 'button' | 'submit' | 'reset' | undefined
  disabled?: boolean | (() => boolean) | undefined
  name?: string | undefined
  value?: string | number | undefined
  form?: string | undefined
  formaction?: string | undefined
  /** Same as `formaction`. */
  formAction?: ButtonAttributes['formaction']
  formmethod?: string | undefined
  /** Same as `formmethod`. */
  formMethod?: ButtonAttributes['formmethod']
  formenctype?: string | undefined
  /** Same as `formenctype`. */
  formEncType?: ButtonAttributes['formenctype']
  formnovalidate?: boolean | undefined
  /** Same as `formnovalidate`. */
  formNoValidate?: ButtonAttributes['formnovalidate']
  formtarget?: string | undefined
  /** Same as `formtarget`. */
  formTarget?: ButtonAttributes['formtarget']
  /** Invoker command run on the `commandFor` target (`show-modal`, `close`, `toggle-popover`, `--custom`…). */
  command?: string | undefined
  /** Id of the element the `command` acts on. */
  commandfor?: string | undefined
  /** Same as `commandfor`. */
  commandFor?: ButtonAttributes['commandfor']
}

export interface TextareaAttributes extends PyreonHTMLAttributes<HTMLTextAreaElement> {
  value?: string | number | (() => string | number) | undefined
  defaultValue?: string | number | undefined
  placeholder?: string | (() => string) | undefined
  disabled?: boolean | (() => boolean) | undefined
  // `readOnly` is paired with `disabled` semantically — both accept a
  // reactive callable so consumers can spread `useForm.register()`'s
  // return value (which produces `readOnly: Accessor<boolean>`) directly
  // onto `<input>` / `<textarea>` without losing reactivity.
  readonly?: boolean | (() => boolean) | undefined
  /** Same as `readonly`. */
  readOnly?: TextareaAttributes['readonly']
  required?: boolean | (() => boolean) | undefined
  rows?: number | undefined
  cols?: number | undefined
  minlength?: number | undefined
  /** Same as `minlength`. */
  minLength?: TextareaAttributes['minlength']
  maxlength?: number | undefined
  /** Same as `maxlength`. */
  maxLength?: TextareaAttributes['maxlength']
  name?: string | (() => string | undefined) | undefined
  autoFocus?: boolean | undefined
  form?: string | undefined
  wrap?: 'hard' | 'soft' | 'off' | undefined
  autocomplete?: string | undefined
  /** Same as `autocomplete`. */
  autoComplete?: TextareaAttributes['autocomplete']
  /** Submits the text direction under this name alongside the value. */
  dirname?: string | undefined
  /** Same as `dirname`. */
  dirName?: TextareaAttributes['dirname']
}

export interface SelectAttributes extends PyreonHTMLAttributes<HTMLSelectElement> {
  /** The choice. A plain value is the one it starts with, a signal moves it; the user can change both. */
  value?: string | number | readonly string[] | (() => string | number | readonly string[]) | undefined
  disabled?: boolean | (() => boolean) | undefined
  required?: boolean | (() => boolean) | undefined
  multiple?: boolean | undefined
  name?: string | (() => string | undefined) | undefined
  size?: number | undefined
  form?: string | undefined
  autoFocus?: boolean | undefined
  autocomplete?: string | undefined
  /** Same as `autocomplete`. */
  autoComplete?: SelectAttributes['autocomplete']
}

/** `<optgroup>` — a labelled group of options; `disabled` disables every option in it. */
interface OptgroupAttributes extends PyreonHTMLAttributes<HTMLOptGroupElement> {
  label?: string | (() => string) | undefined
  disabled?: boolean | (() => boolean) | undefined
}

/** `<fieldset>` — a `disabled` fieldset disables every form control inside it. */
interface FieldsetAttributes extends PyreonHTMLAttributes<HTMLFieldSetElement> {
  disabled?: boolean | (() => boolean) | undefined
  form?: string | undefined
  name?: string | undefined
}

/** `<output>` — the result of a calculation over the controls named in `for`. */
interface OutputAttributes extends PyreonHTMLAttributes<HTMLOutputElement> {
  for?: string | undefined
  htmlFor?: string | undefined
  form?: string | undefined
  name?: string | undefined
}

interface OptionAttributes extends PyreonHTMLAttributes<HTMLOptionElement> {
  value?: string | number | (() => string | number) | undefined
  disabled?: boolean | (() => boolean) | undefined
  selected?: boolean | (() => boolean) | undefined
  label?: string | undefined
}

export interface FormAttributes extends PyreonHTMLAttributes<HTMLFormElement> {
  action?: string | undefined
  /** `dialog` closes the surrounding `<dialog>` instead of sending the form. */
  method?: 'get' | 'post' | 'dialog' | undefined
  enctype?: string | undefined
  /** Same as `enctype`. */
  encType?: FormAttributes['enctype']
  novalidate?: boolean | undefined
  /** Same as `novalidate`. */
  noValidate?: FormAttributes['novalidate']
  target?: string | undefined
  name?: string | undefined
  autocomplete?: string | undefined
  /** Same as `autocomplete`. */
  autoComplete?: FormAttributes['autocomplete']
  'accept-charset'?: DashedAttribute<string>
  /** Same as `accept-charset`. */
  acceptCharset?: FormAttributes['accept-charset']
  rel?: string | undefined
  /** Fired when the data of the form is collected. `e.formData` can be changed before it is sent. */
  onFormData?: ((e: TargetedEvent<HTMLFormElement, FormDataEvent>) => void) | undefined
}

export interface ImgAttributes extends PyreonHTMLAttributes<HTMLImageElement> {
  src?: string | (() => string) | undefined
  alt?: string | (() => string) | undefined
  width?: number | string | (() => number | string) | undefined
  height?: number | string | (() => number | string) | undefined
  loading?: 'lazy' | 'eager' | (() => 'lazy' | 'eager') | undefined
  decoding?: 'auto' | 'async' | 'sync' | undefined
  crossorigin?: 'anonymous' | 'use-credentials' | '' | undefined
  /** Same as `crossorigin`. */
  crossOrigin?: ImgAttributes['crossorigin']
  referrerpolicy?: string | undefined
  /** Same as `referrerpolicy`. */
  referrerPolicy?: ImgAttributes['referrerpolicy']
  srcset?: string | (() => string) | undefined
  /** Same as `srcset`. */
  srcSet?: ImgAttributes['srcset']
  sizes?: string | (() => string) | undefined
  fetchpriority?: 'high' | 'low' | 'auto' | (() => 'high' | 'low' | 'auto' | undefined) | undefined
  /** Same as `fetchpriority`. */
  fetchPriority?: ImgAttributes['fetchpriority']
  ismap?: boolean | undefined
  /** Same as `ismap`. */
  isMap?: ImgAttributes['ismap']
  usemap?: string | undefined
  /** Same as `usemap`. */
  useMap?: ImgAttributes['usemap']
}

interface VideoAttributes extends PyreonHTMLAttributes<HTMLVideoElement> {
  src?: string | (() => string) | undefined
  width?: number | string | undefined
  height?: number | string | undefined
  controls?: boolean | undefined
  autoplay?: boolean | undefined
  /** Same as `autoplay`. */
  autoPlay?: VideoAttributes['autoplay']
  muted?: boolean | undefined
  loop?: boolean | undefined
  poster?: string | (() => string) | undefined
  loading?: 'lazy' | 'eager' | undefined
  preload?: 'none' | 'metadata' | 'auto' | '' | undefined
  playsinline?: boolean | undefined
  /** Same as `playsinline`. */
  playsInline?: VideoAttributes['playsinline']
  crossorigin?: 'anonymous' | 'use-credentials' | '' | undefined
  /** Same as `crossorigin`. */
  crossOrigin?: VideoAttributes['crossorigin']
  disablepictureinpicture?: boolean | undefined
  /** Same as `disablepictureinpicture`. */
  disablePictureInPicture?: VideoAttributes['disablepictureinpicture']
  disableremoteplayback?: boolean | undefined
  /** Same as `disableremoteplayback`. */
  disableRemotePlayback?: VideoAttributes['disableremoteplayback']
  onEnterPictureInPicture?: ((e: TargetedEvent<HTMLVideoElement, PictureInPictureEvent>) => void) | undefined
  onLeavePictureInPicture?: ((e: TargetedEvent<HTMLVideoElement, PictureInPictureEvent>) => void) | undefined
}

interface AudioAttributes extends PyreonHTMLAttributes<HTMLAudioElement> {
  src?: string | (() => string) | undefined
  controls?: boolean | undefined
  autoplay?: boolean | undefined
  /** Same as `autoplay`. */
  autoPlay?: AudioAttributes['autoplay']
  muted?: boolean | undefined
  loop?: boolean | undefined
  loading?: 'lazy' | 'eager' | undefined
  preload?: 'none' | 'metadata' | 'auto' | '' | undefined
  crossorigin?: 'anonymous' | 'use-credentials' | '' | undefined
  /** Same as `crossorigin`. */
  crossOrigin?: AudioAttributes['crossorigin']
}

interface LabelAttributes extends PyreonHTMLAttributes<HTMLLabelElement> {
  htmlFor?: string | undefined
  for?: string | undefined
  form?: string | undefined
}

interface ThAttributes extends PyreonHTMLAttributes<HTMLTableCellElement> {
  colspan?: number | undefined
  /** Same as `colspan`. */
  colSpan?: ThAttributes['colspan']
  rowspan?: number | undefined
  /** Same as `rowspan`. */
  rowSpan?: ThAttributes['rowspan']
  scope?: 'col' | 'row' | 'colgroup' | 'rowgroup' | undefined
  abbr?: string | undefined
  headers?: string | undefined
}

interface TdAttributes extends PyreonHTMLAttributes<HTMLTableCellElement> {
  colspan?: number | undefined
  /** Same as `colspan`. */
  colSpan?: TdAttributes['colspan']
  rowspan?: number | undefined
  /** Same as `rowspan`. */
  rowSpan?: TdAttributes['rowspan']
  headers?: string | undefined
}

/** `<col>` and `<colgroup>` — the number of columns the element spans. */
interface ColAttributes extends PyreonHTMLAttributes<HTMLTableColElement> {
  span?: number | undefined
}

/** `<li value>` — the ordinal of the item in an `<ol>`. */
interface LiAttributes extends PyreonHTMLAttributes<HTMLLIElement> {
  value?: number | (() => number) | undefined
}

interface IframeAttributes extends PyreonHTMLAttributes<HTMLIFrameElement> {
  src?: string | (() => string) | undefined
  width?: number | string | undefined
  height?: number | string | undefined
  allow?: string | undefined
  allowfullscreen?: boolean | undefined
  /** Same as `allowfullscreen`. */
  allowFullScreen?: IframeAttributes['allowfullscreen']
  loading?: 'lazy' | 'eager' | undefined
  name?: string | undefined
  sandbox?: string | undefined
  referrerpolicy?: string | undefined
  /** Same as `referrerpolicy`. */
  referrerPolicy?: IframeAttributes['referrerpolicy']
  title?: string | undefined
  /** Inline document for the frame. The browser prefers it over `src`. */
  srcdoc?: string | (() => string) | undefined
}

interface LinkAttributes extends PyreonHTMLAttributes<HTMLLinkElement> {
  href?: string | (() => string) | undefined
  rel?: string | undefined
  type?: string | undefined
  as?: string | undefined
  media?: string | undefined
  crossorigin?: 'anonymous' | 'use-credentials' | '' | undefined
  /** Same as `crossorigin`. */
  crossOrigin?: LinkAttributes['crossorigin']
  integrity?: string | undefined
  referrerpolicy?: string | undefined
  /** Same as `referrerpolicy`. */
  referrerPolicy?: LinkAttributes['referrerpolicy']
  hreflang?: string | undefined
  sizes?: string | undefined
  imagesrcset?: string | undefined
  /** Same as `imagesrcset`. */
  imageSrcSet?: LinkAttributes['imagesrcset']
  imagesizes?: string | undefined
  /** Same as `imagesizes`. */
  imageSizes?: LinkAttributes['imagesizes']
  fetchpriority?: 'high' | 'low' | 'auto' | undefined
  /** Same as `fetchpriority`. */
  fetchPriority?: LinkAttributes['fetchpriority']
  blocking?: string | undefined
  /** Colour of the site icon for `rel="mask-icon"`. */
  color?: string | undefined
  disabled?: boolean | undefined
}

interface MetaAttributes extends PyreonHTMLAttributes<HTMLMetaElement> {
  name?: string | undefined
  content?: string | (() => string) | undefined
  'http-equiv'?: DashedAttribute<string>
  /** Same as `http-equiv`. */
  httpEquiv?: MetaAttributes['http-equiv']
  charset?: string | undefined
  property?: string | undefined
  media?: string | undefined
}

/** `<base>` — the document's base URL and default navigation target. */
interface BaseAttributes extends PyreonHTMLAttributes<HTMLBaseElement> {
  href?: string | undefined
  target?: '_blank' | '_self' | '_parent' | '_top' | string | undefined
}

/** `<style>` — the media the rules apply to, and render-blocking. */
interface StyleAttributes extends PyreonHTMLAttributes<HTMLStyleElement> {
  media?: string | undefined
  blocking?: string | undefined
}

interface ScriptAttributes extends PyreonHTMLAttributes<HTMLScriptElement> {
  src?: string | (() => string) | undefined
  type?: string | undefined
  async?: boolean | undefined
  defer?: boolean | undefined
  crossorigin?: 'anonymous' | 'use-credentials' | '' | undefined
  /** Same as `crossorigin`. */
  crossOrigin?: ScriptAttributes['crossorigin']
  integrity?: string | undefined
  nomodule?: boolean | undefined
  /** Same as `nomodule`. */
  noModule?: ScriptAttributes['nomodule']
  referrerpolicy?: string | undefined
  /** Same as `referrerpolicy`. */
  referrerPolicy?: ScriptAttributes['referrerpolicy']
  fetchpriority?: 'high' | 'low' | 'auto' | undefined
  /** Same as `fetchpriority`. */
  fetchPriority?: ScriptAttributes['fetchpriority']
  blocking?: string | undefined
}

interface SourceAttributes extends PyreonHTMLAttributes<HTMLSourceElement> {
  src?: string | (() => string) | undefined
  type?: string | undefined
  srcset?: string | (() => string) | undefined
  /** Same as `srcset`. */
  srcSet?: SourceAttributes['srcset']
  sizes?: string | (() => string) | undefined
  media?: string | undefined
  width?: number | string | undefined
  height?: number | string | undefined
}

/** `<track>` — a timed text track for `<video>` / `<audio>`. */
interface TrackAttributes extends PyreonHTMLAttributes<HTMLTrackElement> {
  kind?: 'subtitles' | 'captions' | 'descriptions' | 'chapters' | 'metadata' | undefined
  src?: string | (() => string) | undefined
  srclang?: string | undefined
  label?: string | undefined
  default?: boolean | undefined
  /** Fired when another cue is shown. */
  onCueChange?: ((e: TargetedEvent<HTMLTrackElement>) => void) | undefined
}

/** `<embed>` — an external resource handled by a plugin or the browser. */
interface EmbedAttributes extends PyreonHTMLAttributes<HTMLEmbedElement> {
  src?: string | (() => string) | undefined
  type?: string | undefined
  width?: number | string | undefined
  height?: number | string | undefined
}

/** `<object>` — an external resource (an image, a nested browsing context). */
interface ObjectAttributes extends PyreonHTMLAttributes<HTMLObjectElement> {
  data?: string | (() => string) | undefined
  type?: string | undefined
  name?: string | undefined
  form?: string | undefined
  width?: number | string | undefined
  height?: number | string | undefined
}

/** `<param>` — a parameter for an enclosing `<object>` (obsolete, still parsed). */
interface ParamAttributes extends PyreonHTMLAttributes<HTMLParamElement> {
  name?: string | undefined
  value?: string | undefined
}

/** `<map>` — a named image map, referenced by `<img usemap="#name">`. */
interface MapAttributes extends PyreonHTMLAttributes<HTMLMapElement> {
  name?: string | undefined
}

/** `<area>` — a clickable region of an image map. */
interface AreaAttributes extends PyreonHTMLAttributes<HTMLAreaElement> {
  alt?: string | undefined
  coords?: string | undefined
  shape?: 'rect' | 'circle' | 'poly' | 'default' | undefined
  href?: string | (() => string) | undefined
  target?: '_blank' | '_self' | '_parent' | '_top' | string | undefined
  download?: string | boolean | undefined
  ping?: string | undefined
  rel?: string | undefined
  referrerpolicy?: string | undefined
  /** Same as `referrerpolicy`. */
  referrerPolicy?: AreaAttributes['referrerpolicy']
}

/** `<slot name>` — a named slot in a shadow tree. */
interface SlotAttributes extends PyreonHTMLAttributes<HTMLSlotElement> {
  name?: string | undefined
  /** Fired when other nodes are put into the slot. */
  onSlotChange?: ((e: TargetedEvent<HTMLSlotElement>) => void) | undefined
}

/** `<template>` — declarative shadow DOM attributes. */
interface TemplateAttributes extends PyreonHTMLAttributes<HTMLTemplateElement> {
  shadowrootmode?: 'open' | 'closed' | undefined
  /** Same as `shadowrootmode`. */
  shadowRootMode?: TemplateAttributes['shadowrootmode']
  shadowrootdelegatesfocus?: boolean | undefined
  /** Same as `shadowrootdelegatesfocus`. */
  shadowRootDelegatesFocus?: TemplateAttributes['shadowrootdelegatesfocus']
  shadowrootclonable?: boolean | undefined
  /** Same as `shadowrootclonable`. */
  shadowRootClonable?: TemplateAttributes['shadowrootclonable']
  shadowrootserializable?: boolean | undefined
  /** Same as `shadowrootserializable`. */
  shadowRootSerializable?: TemplateAttributes['shadowrootserializable']
  shadowrootslotassignment?: 'named' | 'manual' | undefined
  shadowrootcustomelementregistry?: boolean | undefined
  /** Updates the existing content that this name refers to. */
  for?: string | undefined
}

interface ProgressAttributes extends PyreonHTMLAttributes<HTMLProgressElement> {
  value?: number | (() => number) | undefined
  max?: number | undefined
}

interface MeterAttributes extends PyreonHTMLAttributes<HTMLMeterElement> {
  value?: number | (() => number) | undefined
  min?: number | undefined
  max?: number | undefined
  low?: number | undefined
  high?: number | undefined
  optimum?: number | undefined
}

interface DetailsAttributes extends PyreonHTMLAttributes<HTMLDetailsElement> {
  open?: boolean | (() => boolean) | undefined
  /** Groups `<details>` elements into an exclusive accordion: opening one closes the others. */
  name?: string | undefined
}

interface DialogAttributes extends PyreonHTMLAttributes<HTMLDialogElement> {
  open?: boolean | (() => boolean) | undefined
  /** Which user actions close the dialog: `any` (light dismiss), `closerequest` (Escape) or `none`. */
  closedby?: 'any' | 'closerequest' | 'none' | undefined
  /** Same as `closedby`. */
  closedBy?: DialogAttributes['closedby']
  /** Fired after the dialog closes, by `close()`, a form with `method="dialog"` or Escape. */
  onClose?: ((e: TargetedEvent<HTMLDialogElement>) => void) | undefined
  /** Fired when the user asks to dismiss it (Escape). `preventDefault()` keeps it open. */
  onCancel?: ((e: TargetedEvent<HTMLDialogElement>) => void) | undefined
}

interface OlAttributes extends PyreonHTMLAttributes<HTMLOListElement> {
  start?: number | undefined
  reversed?: boolean | undefined
  type?: '1' | 'a' | 'A' | 'i' | 'I' | undefined
}

/** `<time datetime>` — the machine-readable form of the displayed date. */
interface TimeAttributes extends PyreonHTMLAttributes<HTMLTimeElement> {
  datetime?: string | (() => string) | undefined
}

/** `<blockquote cite>` / `<q cite>` — URL of the quoted source. */
interface QuoteAttributes extends PyreonHTMLAttributes<HTMLQuoteElement> {
  cite?: string | (() => string) | undefined
}

/** `<del>` / `<ins>` — source of, and time of, the edit. */
interface ModAttributes extends PyreonHTMLAttributes<HTMLModElement> {
  cite?: string | (() => string) | undefined
  datetime?: string | (() => string) | undefined
}

/** `<data value>` — the machine-readable value of the content. */
interface DataAttributes extends PyreonHTMLAttributes<HTMLDataElement> {
  value?: string | number | (() => string | number) | undefined
}

interface CanvasAttributes extends PyreonHTMLAttributes<HTMLCanvasElement> {
  width?: number | string | undefined
  height?: number | string | undefined
  /** Fired when the browser takes the drawing back, for example because the graphics card was reset. */
  onContextLost?: ((e: TargetedEvent<HTMLCanvasElement>) => void) | undefined
  onContextRestored?: ((e: TargetedEvent<HTMLCanvasElement>) => void) | undefined
}

/**
 * A custom element (a tag with a dash). It defines its own attributes,
 * properties and events, so every name and value is accepted. The global HTML
 * attributes keep their types.
 */
// oxlint-disable-next-line typescript/no-explicit-any -- a ref gets the element's own class.
export interface CustomElementAttributes extends PyreonHTMLAttributes<any> {
  // oxlint-disable-next-line typescript/no-explicit-any -- the event type is the element's own.
  [event: `on${Capitalize<string>}`]: ((event: any) => void) | undefined
  [name: string]: unknown
}

/**
 * Attributes for SVG intrinsic elements (`<svg>`, `<path>`, `<g>`, …).
 *
 * Every attribute of the SVG 2 standard, in the standard's spelling:
 * `viewBox`, `stroke-width`. To add a name that is not in the standard,
 * augment this interface via module augmentation:
 *
 * ```ts
 * // svg-augment.d.ts (anywhere in your project's `include`)
 * declare module '@pyreon/core' {
 *   interface SvgAttributes {
 *     'my-custom-attr'?: string | undefined
 *   }
 * }
 * ```
 *
 * The augmentation merges into the interface every SVG element uses, so
 * `<path my-custom-attr="…">` typechecks project-wide. Do NOT reach for
 * `declare global { namespace JSX { interface SvgAttributes … } }` — that
 * declares a *separate* `JSX.SvgAttributes` and does not merge here.
 */
export interface SvgAttributes extends PyreonHTMLAttributes<SVGElement> {
  viewBox?: string | undefined
  xmlns?: string | undefined
  fill?: string | (() => string) | undefined
  stroke?: string | (() => string) | undefined
  'stroke-width'?: DashedAttribute<string | number>
  'stroke-linecap'?: DashedAttribute<'butt' | 'round' | 'square'>
  'stroke-linejoin'?: DashedAttribute<'miter' | 'round' | 'bevel'>
  'fill-rule'?: DashedAttribute<'nonzero' | 'evenodd'>
  'clip-rule'?: DashedAttribute<'nonzero' | 'evenodd'>
  'clip-path'?: DashedAttribute<string>
  d?: string | (() => string) | undefined
  // Geometry attrs accept the reactive accessor form, like `fill` / `stroke` /
  // `d` / `transform` above — a patched-in-place SVG (minimap rects, helper
  // lines, an animated indicator) binds these per frame, and the accessor
  // variant is the canonical reactive-attribute shape (`x={() => …}`). See
  // anti-patterns → "`as never` casts on accessor-form JSX attribute values":
  // the fix for a missing variant is HERE, never a cast at the call site.
  cx?: string | number | (() => string | number) | undefined
  cy?: string | number | (() => string | number) | undefined
  r?: string | number | (() => string | number) | undefined
  fx?: string | number | (() => string | number) | undefined
  fy?: string | number | (() => string | number) | undefined
  fr?: string | number | (() => string | number) | undefined
  z?: string | number | (() => string | number) | undefined
  rx?: string | number | (() => string | number) | undefined
  ry?: string | number | (() => string | number) | undefined
  x?: string | number | (() => string | number) | undefined
  y?: string | number | (() => string | number) | undefined
  x1?: string | number | (() => string | number) | undefined
  y1?: string | number | (() => string | number) | undefined
  x2?: string | number | (() => string | number) | undefined
  y2?: string | number | (() => string | number) | undefined
  width?: string | number | (() => string | number) | undefined
  height?: string | number | (() => string | number) | undefined
  transform?: string | (() => string) | undefined
  opacity?: string | number | (() => string | number) | undefined
  points?: string | (() => string) | undefined
  'font-size'?: DashedAttribute<string | number>
  'text-anchor'?: DashedAttribute<'start' | 'middle' | 'end'>
  'dominant-baseline'?: DashedAttribute<string>
  'alignment-baseline'?: DashedAttribute<string>
  'baseline-shift'?: DashedAttribute<string | number>
  'font-family'?: DashedAttribute<string>
  'font-size-adjust'?: DashedAttribute<string | number>
  'font-stretch'?: DashedAttribute<string>
  'font-style'?: DashedAttribute<string>
  'font-variant'?: DashedAttribute<string>
  'font-weight'?: DashedAttribute<string | number>
  'text-decoration'?: DashedAttribute<string>
  'unicode-bidi'?: DashedAttribute<string>
  'glyph-orientation-horizontal'?: DashedAttribute<string>
  'glyph-orientation-vertical'?: DashedAttribute<string>
  direction?: 'ltr' | 'rtl' | undefined
  // Gradient & pattern
  gradientUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  gradientTransform?: string | undefined
  patternUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  patternContentUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  patternTransform?: string | undefined
  spreadMethod?: 'pad' | 'reflect' | 'repeat' | undefined
  // Marker
  markerWidth?: string | number | undefined
  markerHeight?: string | number | undefined
  markerUnits?: 'strokeWidth' | 'userSpaceOnUse' | undefined
  orient?: string | number | undefined
  refX?: string | number | undefined
  refY?: string | number | undefined
  'marker-start'?: DashedAttribute<string>
  'marker-mid'?: DashedAttribute<string>
  'marker-end'?: DashedAttribute<string>
  // Clipping & masking
  maskUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  maskContentUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  clipPathUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  clip?: string | undefined
  // Filter
  filterUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  primitiveUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  // Presentation
  preserveAspectRatio?: string | undefined
  'color-interpolation'?: DashedAttribute<string>
  'color-interpolation-filters'?: DashedAttribute<string>
  'shape-rendering'?: DashedAttribute<string>
  'image-rendering'?: DashedAttribute<string>
  'text-rendering'?: DashedAttribute<string>
  'pointer-events'?: DashedAttribute<string>
  'transform-origin'?: DashedAttribute<string>
  visibility?: string | undefined
  display?: string | undefined
  overflow?: string | undefined
  cursor?: string | undefined
  // Text
  dx?: string | number | undefined
  dy?: string | number | undefined
  textLength?: string | number | undefined
  lengthAdjust?: 'spacing' | 'spacingAndGlyphs' | undefined
  'writing-mode'?: DashedAttribute<string>
  'letter-spacing'?: DashedAttribute<string | number>
  'word-spacing'?: DashedAttribute<string | number>
  rotate?: string | number | undefined
  // Text on a path
  startOffset?: string | number | undefined
  method?: 'align' | 'stretch' | undefined
  spacing?: 'auto' | 'exact' | undefined
  side?: 'left' | 'right' | undefined
  path?: string | undefined
  // Path
  pathLength?: number | undefined
  'path-length'?: DashedAttribute<number>
  // Use/href
  href?: string | undefined
  'xlink:href'?: string | undefined
  'xlink:title'?: string | undefined
  'xmlns:xlink'?: string | undefined
  'xml:space'?: string | undefined
  // `<a>`, `<image>`, `<script>`, `<style>` in SVG
  target?: '_blank' | '_self' | '_parent' | '_top' | string | undefined
  download?: string | boolean | undefined
  ping?: string | undefined
  rel?: string | undefined
  hreflang?: string | undefined
  referrerpolicy?: string | undefined
  crossorigin?: 'anonymous' | 'use-credentials' | '' | undefined
  media?: string | undefined
  // Conditional processing
  requiredExtensions?: string | undefined
  systemLanguage?: string | undefined
  // References (paint servers, clip, mask, filter)
  mask?: string | undefined
  'mask-type'?: DashedAttribute<string>
  filter?: string | undefined
  color?: string | undefined
  'stop-color'?: DashedAttribute<string>
  'stop-opacity'?: DashedAttribute<string | number>
  offset?: string | number | undefined
  // Fill / stroke presentation
  'fill-opacity'?: DashedAttribute<string | number>
  'stroke-opacity'?: DashedAttribute<string | number>
  'stroke-dasharray'?: DashedAttribute<string | number>
  'stroke-dashoffset'?: DashedAttribute<string | number>
  'stroke-miterlimit'?: DashedAttribute<string | number>
  'paint-order'?: DashedAttribute<string>
  'vector-effect'?: DashedAttribute<string>
  'mix-blend-mode'?: DashedAttribute<string>
  // Filter-primitive attributes (feGaussianBlur, feColorMatrix, feFlood, …)
  in?: string | undefined
  in2?: string | undefined
  result?: string | undefined
  mode?: string | undefined
  type?: string | undefined
  values?: string | number | undefined
  stdDeviation?: string | number | undefined
  operator?: string | undefined
  radius?: string | number | undefined
  scale?: string | number | undefined
  'flood-color'?: DashedAttribute<string>
  'flood-opacity'?: DashedAttribute<string | number>
  'lighting-color'?: DashedAttribute<string>
  baseFrequency?: string | number | undefined
  numOctaves?: string | number | undefined
  seed?: string | number | undefined
  edgeMode?: string | undefined
  kernelMatrix?: string | undefined
  kernelUnitLength?: string | number | undefined
  divisor?: string | number | undefined
  bias?: string | number | undefined
  targetX?: number | undefined
  targetY?: number | undefined
  preserveAlpha?: 'true' | 'false' | undefined
  stitchTiles?: 'stitch' | 'noStitch' | undefined
  order?: string | number | undefined
  k1?: string | number | undefined
  k2?: string | number | undefined
  k3?: string | number | undefined
  k4?: string | number | undefined
  xChannelSelector?: string | undefined
  yChannelSelector?: string | undefined
  surfaceScale?: string | number | undefined
  specularConstant?: string | number | undefined
  specularExponent?: string | number | undefined
  diffuseConstant?: string | number | undefined
  azimuth?: string | number | undefined
  elevation?: string | number | undefined
  pointsAtX?: string | number | undefined
  pointsAtY?: string | number | undefined
  pointsAtZ?: string | number | undefined
  limitingConeAngle?: string | number | undefined
  tableValues?: string | undefined
  slope?: string | number | undefined
  intercept?: string | number | undefined
  amplitude?: string | number | undefined
  exponent?: string | number | undefined
  // Animation (`<animate>`, `<animateMotion>`, `<animateTransform>`, `<set>`)
  attributeName?: string | undefined
  begin?: string | undefined
  dur?: string | undefined
  end?: string | undefined
  min?: string | undefined
  max?: string | undefined
  restart?: 'always' | 'whenNotActive' | 'never' | undefined
  repeatCount?: string | number | undefined
  repeatDur?: string | undefined
  from?: string | number | undefined
  to?: string | number | undefined
  by?: string | number | undefined
  calcMode?: 'discrete' | 'linear' | 'paced' | 'spline' | undefined
  keyTimes?: string | undefined
  keySplines?: string | undefined
  keyPoints?: string | undefined
  additive?: 'replace' | 'sum' | undefined
  accumulate?: 'none' | 'sum' | undefined
  origin?: string | undefined
  // The timeline of an `<svg>`
  playbackorder?: 'all' | 'forwardsonly' | undefined
  timelinebegin?: 'loadend' | 'loadbegin' | undefined
}

/**
 * The SVG attributes for one element: `ref` and the events have its class. Not a
 * type parameter of `SvgAttributes`, because an app that augments the interface
 * would have to repeat it.
 */
type SvgAttributesOf<E extends SVGElement> = Omit<SvgAttributes, keyof PyreonHTMLAttributes> &
  Omit<PyreonHTMLAttributes<E>, 'ref'> & { ref?: RefProp<E> | Ref<SVGElement> | undefined }

/**
 * The attributes of a tag that has only the common ones: `ref` and the events
 * have its class. An object for any HTML element (`createRef<HTMLElement>()`)
 * holds it as well.
 */
export type HtmlAttributesOf<E extends HTMLElement> = Omit<PyreonHTMLAttributes<E>, 'ref'> & {
  ref?: RefProp<E> | Ref<HTMLElement> | undefined
}

declare global {
  namespace JSX {
    /** The type that JSX expressions evaluate to */
    type Element = import('./types').VNode

    /**
     * Valid JSX tag types — intrinsic strings + component functions.
     * Components may return VNode, null, strings, functions (reactive getters), etc.
     * An async component returns a promise of one of these: the server waits for it,
     * and the client shows it when it settles.
     * (TS 5.1+ feature)
     */
    type ElementType =
      | keyof IntrinsicElements
      | ((props: any) => import('./types').VNodeChild | Promise<import('./types').VNodeChild>)

    /** Props that can be passed to any JSX element (intrinsic or component) */
    interface IntrinsicAttributes {
      key?: string | number | undefined
    }

    /** Tells TS which prop name carries children in component calls */
    interface ElementChildrenAttribute {
      children: {}
    }

    interface IntrinsicElements {
      // Document structure
      html: HtmlAttributesOf<HTMLHtmlElement>
      head: HtmlAttributesOf<HTMLHeadElement>
      body: HtmlAttributesOf<HTMLBodyElement>
      title: HtmlAttributesOf<HTMLTitleElement>
      base: BaseAttributes
      meta: MetaAttributes
      link: LinkAttributes
      script: ScriptAttributes
      style: StyleAttributes
      noscript: PyreonHTMLAttributes
      // Sections
      main: PyreonHTMLAttributes
      header: PyreonHTMLAttributes
      footer: PyreonHTMLAttributes
      nav: PyreonHTMLAttributes
      aside: PyreonHTMLAttributes
      section: PyreonHTMLAttributes
      article: PyreonHTMLAttributes
      address: PyreonHTMLAttributes
      search: PyreonHTMLAttributes
      h1: HtmlAttributesOf<HTMLHeadingElement>
      h2: HtmlAttributesOf<HTMLHeadingElement>
      h3: HtmlAttributesOf<HTMLHeadingElement>
      h4: HtmlAttributesOf<HTMLHeadingElement>
      h5: HtmlAttributesOf<HTMLHeadingElement>
      h6: HtmlAttributesOf<HTMLHeadingElement>
      hgroup: PyreonHTMLAttributes
      // Block text
      p: HtmlAttributesOf<HTMLParagraphElement>
      pre: HtmlAttributesOf<HTMLPreElement>
      blockquote: QuoteAttributes
      figure: PyreonHTMLAttributes
      figcaption: PyreonHTMLAttributes
      div: HtmlAttributesOf<HTMLDivElement>
      hr: HtmlAttributesOf<HTMLHRElement>
      // Inline text
      span: HtmlAttributesOf<HTMLSpanElement>
      a: AnchorAttributes
      em: PyreonHTMLAttributes
      strong: PyreonHTMLAttributes
      small: PyreonHTMLAttributes
      s: PyreonHTMLAttributes
      cite: PyreonHTMLAttributes
      q: QuoteAttributes
      abbr: PyreonHTMLAttributes
      dfn: PyreonHTMLAttributes
      time: TimeAttributes
      code: PyreonHTMLAttributes
      var: PyreonHTMLAttributes
      samp: PyreonHTMLAttributes
      kbd: PyreonHTMLAttributes
      mark: PyreonHTMLAttributes
      sub: PyreonHTMLAttributes
      sup: PyreonHTMLAttributes
      i: PyreonHTMLAttributes
      b: PyreonHTMLAttributes
      u: PyreonHTMLAttributes
      bdi: PyreonHTMLAttributes
      bdo: PyreonHTMLAttributes
      br: HtmlAttributesOf<HTMLBRElement>
      wbr: PyreonHTMLAttributes
      ruby: PyreonHTMLAttributes
      rt: PyreonHTMLAttributes
      rp: PyreonHTMLAttributes
      data: DataAttributes
      // Edits
      del: ModAttributes
      ins: ModAttributes
      // Lists
      ul: HtmlAttributesOf<HTMLUListElement>
      ol: OlAttributes
      li: LiAttributes
      dl: HtmlAttributesOf<HTMLDListElement>
      dt: PyreonHTMLAttributes
      dd: PyreonHTMLAttributes
      // Forms
      form: FormAttributes
      label: LabelAttributes
      input: InputAttributes
      button: ButtonAttributes
      select: SelectAttributes
      datalist: HtmlAttributesOf<HTMLDataListElement>
      optgroup: OptgroupAttributes
      option: OptionAttributes
      textarea: TextareaAttributes
      output: OutputAttributes
      progress: ProgressAttributes
      meter: MeterAttributes
      fieldset: FieldsetAttributes
      legend: HtmlAttributesOf<HTMLLegendElement>
      // Tables
      table: HtmlAttributesOf<HTMLTableElement>
      caption: HtmlAttributesOf<HTMLTableCaptionElement>
      colgroup: ColAttributes
      col: ColAttributes
      thead: HtmlAttributesOf<HTMLTableSectionElement>
      tbody: HtmlAttributesOf<HTMLTableSectionElement>
      tfoot: HtmlAttributesOf<HTMLTableSectionElement>
      tr: HtmlAttributesOf<HTMLTableRowElement>
      th: ThAttributes
      td: TdAttributes
      // Media
      img: ImgAttributes
      video: VideoAttributes
      audio: AudioAttributes
      source: SourceAttributes
      track: TrackAttributes
      picture: HtmlAttributesOf<HTMLPictureElement>
      canvas: CanvasAttributes
      map: MapAttributes
      area: AreaAttributes
      svg: SvgAttributes
      path: SvgAttributes
      circle: SvgAttributes
      ellipse: SvgAttributes
      line: SvgAttributes
      polyline: SvgAttributes
      polygon: SvgAttributes
      rect: SvgAttributes
      text: SvgAttributes
      tspan: SvgAttributes
      g: SvgAttributes
      defs: SvgAttributes
      use: SvgAttributes & { href?: string }
      symbol: SvgAttributes
      clipPath: SvgAttributes
      mask: SvgAttributes
      marker: SvgAttributes
      pattern: SvgAttributes
      linearGradient: SvgAttributes
      radialGradient: SvgAttributes
      stop: SvgAttributes
      image: SvgAttributes & { href?: string; 'xlink:href'?: string }
      textPath: SvgAttributes
      tref: SvgAttributes
      desc: SvgAttributes
      metadata: SvgAttributes
      switch: SvgAttributes
      view: SvgAttributes
      foreignObject: SvgAttributesOf<SVGForeignObjectElement>
      // SVG animation
      animate: SvgAttributesOf<SVGAnimateElement>
      animateMotion: SvgAttributesOf<SVGAnimateMotionElement>
      animateTransform: SvgAttributesOf<SVGAnimateTransformElement>
      mpath: SvgAttributesOf<SVGMPathElement>
      set: SvgAttributesOf<SVGSetElement>
      // SVG filters
      filter: SvgAttributes
      feBlend: SvgAttributes
      feColorMatrix: SvgAttributes
      feComponentTransfer: SvgAttributes
      feComposite: SvgAttributes
      feConvolveMatrix: SvgAttributes
      feDiffuseLighting: SvgAttributes
      feDisplacementMap: SvgAttributes
      feDistantLight: SvgAttributes
      feDropShadow: SvgAttributes
      feFlood: SvgAttributes
      feFuncA: SvgAttributes
      feFuncB: SvgAttributes
      feFuncG: SvgAttributes
      feFuncR: SvgAttributes
      feGaussianBlur: SvgAttributes
      feImage: SvgAttributes & { href?: string; 'xlink:href'?: string }
      feMerge: SvgAttributes
      feMergeNode: SvgAttributes
      feMorphology: SvgAttributes
      feOffset: SvgAttributes
      fePointLight: SvgAttributes
      feSpecularLighting: SvgAttributes
      feSpotLight: SvgAttributes
      feTile: SvgAttributes
      feTurbulence: SvgAttributes
      // Interactive / embedding
      details: DetailsAttributes
      summary: PyreonHTMLAttributes
      dialog: DialogAttributes
      iframe: IframeAttributes
      embed: EmbedAttributes
      object: ObjectAttributes
      param: ParamAttributes
      // Semantic / misc
      menu: HtmlAttributesOf<HTMLMenuElement>
      menuitem: PyreonHTMLAttributes
      template: TemplateAttributes
      slot: SlotAttributes
      portal: PyreonHTMLAttributes
      // Custom elements. The union lets an app declare one of them with an
      // interface that extends PyreonHTMLAttributes: an interface has no index
      // signature, so it does not fit CustomElementAttributes.
      [tagName: `${string}-${string}`]: CustomElementAttributes | PyreonHTMLAttributes<any>
      // Any other tag that is not listed above
      [tagName: string]: PyreonHTMLAttributes<any>
    }
  }
}
