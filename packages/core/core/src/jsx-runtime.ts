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
import type { RefProp } from './ref'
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
export type CSSProperties = { [K in keyof CSSStyleDeclaration]?: string | number }
export type StyleValue = string | CSSProperties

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

/** Common HTML attributes accepted by all Pyreon elements */
export interface PyreonHTMLAttributes<E extends Element = HTMLElement> {
  // Identity
  id?: string | (() => string) | undefined
  class?: ClassValue | (() => ClassValue) | undefined
  className?: ClassValue | (() => ClassValue) | undefined
  style?: StyleValue | (() => StyleValue) | undefined
  // Accessible
  role?: AriaRole | (() => AriaRole | undefined) | undefined
  tabIndex?: number | (() => number) | undefined
  title?: string | (() => string) | undefined
  lang?: string | undefined
  dir?: 'ltr' | 'rtl' | 'auto' | undefined
  hidden?: boolean | (() => boolean) | undefined
  draggable?: Booleanish | undefined
  contentEditable?: Booleanish | 'inherit' | 'plaintext-only' | undefined
  spellCheck?: Booleanish | undefined
  autoCapitalize?: 'off' | 'on' | 'sentences' | 'words' | 'characters' | undefined
  translate?: 'yes' | 'no' | undefined
  enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send' | undefined
  inputMode?:
    | 'none'
    | 'text'
    | 'decimal'
    | 'numeric'
    | 'tel'
    | 'search'
    | 'email'
    | 'url'
    | undefined
  is?: string | undefined
  slot?: string | undefined
  part?: string | undefined
  popover?: 'auto' | 'manual' | undefined
  popoverTarget?: string | undefined
  popoverTargetAction?: 'toggle' | 'show' | 'hide' | undefined
  inert?: boolean | undefined
  /** Keyboard shortcut hint for the element (`accesskey`). */
  accessKey?: string | undefined
  /** Focus the element when the page or dialog opens. A global attribute in HTML. */
  autoFocus?: boolean | undefined
  /** Cryptographic nonce matched against a CSP `script-src`/`style-src` source. */
  nonce?: string | undefined
  // Microdata
  itemScope?: boolean | undefined
  itemType?: string | undefined
  itemProp?: string | undefined
  itemId?: string | undefined
  itemRef?: string | undefined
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
  // React-compat alias for onDblClick — compiler maps to `dblclick` DOM event.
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
  onToggle?: ((e: TargetedEvent<E>) => void) | undefined
  onLoad?: ((e: TargetedEvent<E>) => void) | undefined
  onError?: ((e: TargetedEvent<E> | string) => void) | undefined
  onAbort?: ((e: TargetedEvent<E>) => void) | undefined
  onSelect?: ((e: TargetedEvent<E>) => void) | undefined
  onCopy?: ((e: TargetedEvent<E, ClipboardEvent>) => void) | undefined
  onCut?: ((e: TargetedEvent<E, ClipboardEvent>) => void) | undefined
  onPaste?: ((e: TargetedEvent<E, ClipboardEvent>) => void) | undefined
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
  readOnly?: boolean | (() => boolean) | undefined
  required?: boolean | (() => boolean) | undefined
  min?: string | number | undefined
  max?: string | number | undefined
  step?: string | number | undefined
  minLength?: number | undefined
  maxLength?: number | undefined
  pattern?: string | undefined
  multiple?: boolean | undefined
  name?: string | undefined
  accept?: string | undefined
  autoComplete?: string | undefined
  autoFocus?: boolean | undefined
  capture?: 'user' | 'environment' | string | undefined
  form?: string | undefined
  formAction?: string | undefined
  formEncType?: string | undefined
  formMethod?: string | undefined
  formNoValidate?: boolean | undefined
  formTarget?: string | undefined
  /** Submits the text direction under this name alongside the value. */
  dirName?: string | undefined
  list?: string | undefined
  size?: number | undefined
  src?: string | (() => string) | undefined
  alt?: string | (() => string) | undefined
  width?: number | string | undefined
  height?: number | string | undefined
}

export interface AnchorAttributes extends PyreonHTMLAttributes<HTMLAnchorElement> {
  href?: string | (() => string) | undefined
  hreflang?: string | undefined
  ping?: string | undefined
  referrerPolicy?: string | undefined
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
  value?: string | undefined
  form?: string | undefined
  formAction?: string | undefined
  formMethod?: string | undefined
  formEncType?: string | undefined
  formNoValidate?: boolean | undefined
  formTarget?: string | undefined
  /** Invoker command run on the `commandFor` target (`show-modal`, `close`, `toggle-popover`, `--custom`…). */
  command?: string | undefined
  /** Id of the element the `command` acts on. */
  commandFor?: string | undefined
}

export interface TextareaAttributes extends PyreonHTMLAttributes<HTMLTextAreaElement> {
  value?: string | (() => string) | undefined
  defaultValue?: string | undefined
  placeholder?: string | (() => string) | undefined
  disabled?: boolean | (() => boolean) | undefined
  // `readOnly` is paired with `disabled` semantically — both accept a
  // reactive callable so consumers can spread `useForm.register()`'s
  // return value (which produces `readOnly: Accessor<boolean>`) directly
  // onto `<input>` / `<textarea>` without losing reactivity.
  readOnly?: boolean | (() => boolean) | undefined
  required?: boolean | (() => boolean) | undefined
  rows?: number | undefined
  cols?: number | undefined
  minLength?: number | undefined
  maxLength?: number | undefined
  name?: string | undefined
  autoFocus?: boolean | undefined
  form?: string | undefined
  wrap?: 'hard' | 'soft' | undefined
  autoComplete?: string | undefined
  /** Submits the text direction under this name alongside the value. */
  dirName?: string | undefined
}

export interface SelectAttributes extends PyreonHTMLAttributes<HTMLSelectElement> {
  value?: string | string[] | (() => string | string[]) | undefined
  defaultValue?: string | string[] | undefined
  disabled?: boolean | (() => boolean) | undefined
  required?: boolean | (() => boolean) | undefined
  multiple?: boolean | undefined
  name?: string | undefined
  size?: number | undefined
  form?: string | undefined
  autoFocus?: boolean | undefined
  autoComplete?: string | undefined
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
  method?: 'get' | 'post' | undefined
  encType?: string | undefined
  noValidate?: boolean | undefined
  target?: string | undefined
  name?: string | undefined
  autoComplete?: string | undefined
  acceptCharset?: string | undefined
  rel?: string | undefined
}

export interface ImgAttributes extends PyreonHTMLAttributes<HTMLImageElement> {
  src?: string | (() => string) | undefined
  alt?: string | (() => string) | undefined
  width?: number | string | (() => number | string) | undefined
  height?: number | string | (() => number | string) | undefined
  loading?: 'lazy' | 'eager' | undefined
  decoding?: 'auto' | 'async' | 'sync' | undefined
  crossOrigin?: 'anonymous' | 'use-credentials' | undefined
  referrerPolicy?: string | undefined
  srcSet?: string | (() => string) | undefined
  sizes?: string | (() => string) | undefined
  fetchPriority?: 'high' | 'low' | 'auto' | undefined
  isMap?: boolean | undefined
  useMap?: string | undefined
}

interface VideoAttributes extends PyreonHTMLAttributes<HTMLVideoElement> {
  src?: string | (() => string) | undefined
  width?: number | string | undefined
  height?: number | string | undefined
  controls?: boolean | undefined
  autoPlay?: boolean | undefined
  muted?: boolean | undefined
  loop?: boolean | undefined
  poster?: string | (() => string) | undefined
  preload?: 'none' | 'metadata' | 'auto' | undefined
  playsInline?: boolean | undefined
  crossOrigin?: 'anonymous' | 'use-credentials' | undefined
  disablePictureInPicture?: boolean | undefined
  disableRemotePlayback?: boolean | undefined
}

interface AudioAttributes extends PyreonHTMLAttributes<HTMLAudioElement> {
  src?: string | (() => string) | undefined
  controls?: boolean | undefined
  autoPlay?: boolean | undefined
  muted?: boolean | undefined
  loop?: boolean | undefined
  preload?: 'none' | 'metadata' | 'auto' | undefined
  crossOrigin?: 'anonymous' | 'use-credentials' | undefined
}

interface LabelAttributes extends PyreonHTMLAttributes<HTMLLabelElement> {
  htmlFor?: string | undefined
  for?: string | undefined
  form?: string | undefined
}

interface ThAttributes extends PyreonHTMLAttributes<HTMLTableCellElement> {
  colSpan?: number | undefined
  rowSpan?: number | undefined
  scope?: 'col' | 'row' | 'colgroup' | 'rowgroup' | undefined
  abbr?: string | undefined
  headers?: string | undefined
}

interface TdAttributes extends PyreonHTMLAttributes<HTMLTableCellElement> {
  colSpan?: number | undefined
  rowSpan?: number | undefined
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
  allowFullScreen?: boolean | undefined
  loading?: 'lazy' | 'eager' | undefined
  name?: string | undefined
  sandbox?: string | undefined
  referrerPolicy?: string | undefined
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
  crossOrigin?: 'anonymous' | 'use-credentials' | undefined
  integrity?: string | undefined
  referrerPolicy?: string | undefined
  hreflang?: string | undefined
  sizes?: string | undefined
  imageSrcSet?: string | undefined
  imageSizes?: string | undefined
  fetchPriority?: 'high' | 'low' | 'auto' | undefined
  blocking?: string | undefined
  disabled?: boolean | undefined
}

interface MetaAttributes extends PyreonHTMLAttributes<HTMLMetaElement> {
  name?: string | undefined
  content?: string | (() => string) | undefined
  httpEquiv?: string | undefined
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
  crossOrigin?: 'anonymous' | 'use-credentials' | undefined
  integrity?: string | undefined
  noModule?: boolean | undefined
  referrerPolicy?: string | undefined
  fetchPriority?: 'high' | 'low' | 'auto' | undefined
  blocking?: string | undefined
}

interface SourceAttributes extends PyreonHTMLAttributes<HTMLSourceElement> {
  src?: string | (() => string) | undefined
  type?: string | undefined
  srcSet?: string | (() => string) | undefined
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
  referrerPolicy?: string | undefined
}

/** `<slot name>` — a named slot in a shadow tree. */
interface SlotAttributes extends PyreonHTMLAttributes<HTMLSlotElement> {
  name?: string | undefined
}

/** `<template>` — declarative shadow DOM attributes. */
interface TemplateAttributes extends PyreonHTMLAttributes<HTMLTemplateElement> {
  shadowRootMode?: 'open' | 'closed' | undefined
  shadowRootDelegatesFocus?: boolean | undefined
  shadowRootClonable?: boolean | undefined
  shadowRootSerializable?: boolean | undefined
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
  closedBy?: 'any' | 'closerequest' | 'none' | undefined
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
}

/**
 * Attributes for SVG intrinsic elements (`<svg>`, `<path>`, `<g>`, …).
 *
 * This is a broad-but-not-exhaustive set — SVG's attribute surface is large.
 * To add attributes downstream (a rare SVG attribute, a vendor extension),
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
  'stroke-width'?: string | number | (() => string | number) | undefined
  'stroke-linecap'?: 'butt' | 'round' | 'square' | undefined
  'stroke-linejoin'?: 'miter' | 'round' | 'bevel' | undefined
  'fill-rule'?: 'nonzero' | 'evenodd' | undefined
  'clip-rule'?: 'nonzero' | 'evenodd' | undefined
  'clip-path'?: string | undefined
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
  'font-size'?: string | number | undefined
  'text-anchor'?: 'start' | 'middle' | 'end' | undefined
  'dominant-baseline'?: string | undefined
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
  // Clipping & masking
  maskUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  maskContentUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  clipPathUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  // Filter
  filterUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  primitiveUnits?: 'userSpaceOnUse' | 'objectBoundingBox' | undefined
  // Presentation
  preserveAspectRatio?: string | undefined
  'color-interpolation'?: string | undefined
  'color-interpolation-filters'?: string | undefined
  'shape-rendering'?: string | undefined
  'image-rendering'?: string | undefined
  'text-rendering'?: string | undefined
  'pointer-events'?: string | undefined
  visibility?: string | undefined
  display?: string | undefined
  overflow?: string | undefined
  cursor?: string | undefined
  // Text
  dx?: string | number | undefined
  dy?: string | number | undefined
  textLength?: string | number | undefined
  lengthAdjust?: 'spacing' | 'spacingAndGlyphs' | undefined
  'writing-mode'?: string | undefined
  'letter-spacing'?: string | number | undefined
  'word-spacing'?: string | number | undefined
  // Path
  pathLength?: number | undefined
  // Use/href
  href?: string | undefined
  'xlink:href'?: string | undefined
  'xmlns:xlink'?: string | undefined
  'xml:space'?: string | undefined
  // References (paint servers, clip, mask, filter)
  mask?: string | undefined
  'mask-type'?: string | undefined
  filter?: string | undefined
  color?: string | undefined
  'stop-color'?: string | undefined
  'stop-opacity'?: string | number | undefined
  offset?: string | number | undefined
  // Fill / stroke presentation
  'fill-opacity'?: string | number | (() => string | number) | undefined
  'stroke-opacity'?: string | number | (() => string | number) | undefined
  'stroke-dasharray'?: string | number | undefined
  'stroke-dashoffset'?: string | number | undefined
  'stroke-miterlimit'?: string | number | undefined
  'paint-order'?: string | undefined
  'vector-effect'?: string | undefined
  'mix-blend-mode'?: string | undefined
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
  'flood-color'?: string | undefined
  'flood-opacity'?: string | number | undefined
  baseFrequency?: string | number | undefined
  numOctaves?: string | number | undefined
  seed?: string | number | undefined
  edgeMode?: string | undefined
  kernelMatrix?: string | undefined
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
  tableValues?: string | undefined
  slope?: string | number | undefined
  intercept?: string | number | undefined
  amplitude?: string | number | undefined
  exponent?: string | number | undefined
}

declare global {
  namespace JSX {
    /** The type that JSX expressions evaluate to */
    type Element = import('./types').VNode

    /**
     * Valid JSX tag types — intrinsic strings + component functions.
     * Components may return VNode, null, strings, functions (reactive getters), etc.
     * (TS 5.1+ feature)
     */
    type ElementType = keyof IntrinsicElements | ((props: any) => import('./types').VNodeChild)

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
      html: PyreonHTMLAttributes
      head: PyreonHTMLAttributes
      body: PyreonHTMLAttributes
      title: PyreonHTMLAttributes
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
      h1: PyreonHTMLAttributes
      h2: PyreonHTMLAttributes
      h3: PyreonHTMLAttributes
      h4: PyreonHTMLAttributes
      h5: PyreonHTMLAttributes
      h6: PyreonHTMLAttributes
      hgroup: PyreonHTMLAttributes
      // Block text
      p: PyreonHTMLAttributes
      pre: PyreonHTMLAttributes
      blockquote: QuoteAttributes
      figure: PyreonHTMLAttributes
      figcaption: PyreonHTMLAttributes
      div: PyreonHTMLAttributes
      hr: PyreonHTMLAttributes
      // Inline text
      span: PyreonHTMLAttributes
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
      br: PyreonHTMLAttributes
      wbr: PyreonHTMLAttributes
      ruby: PyreonHTMLAttributes
      rt: PyreonHTMLAttributes
      rp: PyreonHTMLAttributes
      data: DataAttributes
      // Edits
      del: ModAttributes
      ins: ModAttributes
      // Lists
      ul: PyreonHTMLAttributes
      ol: OlAttributes
      li: LiAttributes
      dl: PyreonHTMLAttributes
      dt: PyreonHTMLAttributes
      dd: PyreonHTMLAttributes
      // Forms
      form: FormAttributes
      label: LabelAttributes
      input: InputAttributes
      button: ButtonAttributes
      select: SelectAttributes
      datalist: PyreonHTMLAttributes
      optgroup: OptgroupAttributes
      option: OptionAttributes
      textarea: TextareaAttributes
      output: OutputAttributes
      progress: ProgressAttributes
      meter: MeterAttributes
      fieldset: FieldsetAttributes
      legend: PyreonHTMLAttributes
      // Tables
      table: PyreonHTMLAttributes
      caption: PyreonHTMLAttributes
      colgroup: ColAttributes
      col: ColAttributes
      thead: PyreonHTMLAttributes
      tbody: PyreonHTMLAttributes
      tfoot: PyreonHTMLAttributes
      tr: PyreonHTMLAttributes
      th: ThAttributes
      td: TdAttributes
      // Media
      img: ImgAttributes
      video: VideoAttributes
      audio: AudioAttributes
      source: SourceAttributes
      track: TrackAttributes
      picture: PyreonHTMLAttributes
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
      stop: SvgAttributes & {
        offset?: string | number
        'stop-color'?: string
        'stop-opacity'?: string | number
      }
      image: SvgAttributes & { href?: string; 'xlink:href'?: string }
      textPath: SvgAttributes
      tref: SvgAttributes
      desc: SvgAttributes
      metadata: SvgAttributes
      switch: SvgAttributes
      view: SvgAttributes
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
      menu: PyreonHTMLAttributes
      menuitem: PyreonHTMLAttributes
      template: TemplateAttributes
      slot: SlotAttributes
      portal: PyreonHTMLAttributes
      // Catch-all for custom elements and data-* attrs
      [tagName: string]: PyreonHTMLAttributes<any>
    }
  }
}
