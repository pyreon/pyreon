/**
 * HTML prop filtering. Prevents unknown props from being forwarded to DOM
 * elements (which causes warnings). Props starting with `$` are
 * transient (styling-only) and are always filtered out.
 */
import { type ClassValue, cx } from '@pyreon/core'
import { _copyProp } from '@pyreon/core/internal'

/** HTML attributes that every element passes on, in the spelling of the JSX types. */
const HTML_NAMES =
  'abbr accept acceptCharset accessKey action allow allowFullScreen alt async autoCapitalize ' +
  'autoComplete autoCorrect autoFocus autoPlay blocking capture cellPadding cellSpacing charSet ' +
  'checked cite class className closedBy cols colSpan commandFor contentEditable controls ' +
  'controlsList coords crossOrigin customelementregistry dangerouslySetInnerHTML dateTime decoding ' +
  'default defaultChecked defaultValue defer dir dirName disabled disablePictureInPicture ' +
  'disableRemotePlayback download draggable encType enterKeyHint exportparts fetchPriority for form ' +
  'formAction formEncType formMethod formNoValidate formTarget frameBorder headers headingoffset ' +
  'headingreset height hidden high href hrefLang htmlFor httpEquiv id imageSizes imageSrcSet ' +
  'indeterminate inert innerHTML inputMode integrity is isMap itemId itemProp itemRef itemScope ' +
  'itemType key lang list loading loop low max maxLength media method min minLength multiple muted ' +
  'name noModule nonce noValidate open optimum part pattern ping placeholder playsInline popover ' +
  'popoverTarget popoverTargetAction poster preload readOnly ref referrerPolicy rel required ' +
  'reversed role rows rowSpan sandbox scope scoped scrolling selected shadowRootClonable ' +
  'shadowrootcustomelementregistry shadowRootDelegatesFocus shadowRootMode shadowRootSerializable ' +
  'shadowrootslotassignment shape size sizes slot span spellCheck src srcDoc srcLang srcSet start ' +
  'step style summary tabIndex target title translate type useMap value width wrap ' +
  'writingsuggestions'

/** A `$`-prefixed prop is for styling, never an attribute. */
export const isTransient = (key: string): boolean => key.charCodeAt(0) === 36

/**
 * HTML attributes that are also common names for styling props (`color`,
 * `label`), with the elements that have them. On any other element the prop is
 * for styling and is not forwarded. A custom element (a tag with a dash)
 * decides about its attributes itself, so it gets them too.
 */
const OWN_NAMES: Record<string, RegExp> = {
  alpha: /^input$|-/,
  colorspace: /^input$|-/,
  switch: /^input$|-/,
  color: /^link$|-/,
  command: /^button$|-/,
  content: /^meta$|-/,
  property: /^meta$|-/,
  data: /^object$|-/,
  kind: /^track$|-/,
  label: /^(option|optgroup|track)$|-/,
}

/**
 * `true`: forwarded on every element. A pattern: only on the tags it matches.
 *
 * A null-prototype object, so one property read answers on the hot path and
 * `Object.prototype` keys are not found. `standard-attributes.test.ts` walks
 * the attribute list of the HTML standard against `filterProps`.
 */
const FORWARDED: Record<string, true | RegExp> = Object.create(null)

for (const name of HTML_NAMES.split(' ')) {
  FORWARDED[name] = true
  // The spelling of the HTML standard: `tabindex` for `tabIndex`.
  FORWARDED[name.toLowerCase()] = true
}

Object.assign(FORWARDED, OWN_NAMES)

/** Whether a DOM element gets the prop `key` as an attribute, property or event listener. */
export const forwards = (key: string, tag: string): boolean => {
  const on = FORWARDED[key]
  if (on === true) return true
  // `on` and a capital letter is an event handler. Not a list of names, so
  // `onToggle` on `<details>` and a custom event pass like on the plain element.
  if (key.startsWith('on') && key.charCodeAt(2) < 91 /* after 'Z' */) return true

  // A name with a dash is always an attribute: `data-*`, `aria-*`, `stroke-width`.
  return key.includes('-') || on?.test(tag) === true
}

/**
 * Copy one own prop by its DESCRIPTOR, not its value: a getter-shaped reactive
 * `_rp` prop (what the compiler emits for `<X title={sig()} />`) would be FIRED
 * and frozen by a value read. A static prop copies identically.
 *
 * `_copyProp` forces `configurable: true`: a source descriptor created by
 * `Object.defineProperty` without an explicit flag is non-configurable, and
 * the copied key could then not be redefined downstream (`TypeError: Cannot
 * redefine property`). `mergeProps` in `@pyreon/core` does the same.
 */
const copyOwn = (from: object, to: object, key: string): void => {
  const own = Object.getOwnPropertyDescriptor(from, key)
  /* v8 ignore else -- `Object.keys` guarantees an own descriptor; only an
     exotic Proxy whose ownKeys/getOwnPropertyDescriptor disagree gets there */
  if (own) _copyProp(to, key, own)
}

/**
 * Keeps the props that a DOM element takes: the attributes of the HTML
 * standard, event handlers, `data-*` and `aria-*`. Drops unknown and
 * `$`-prefixed props. Pass the `tag` to also keep the attributes that belong to
 * some elements only, such as `label` on `<option>`.
 */
export const filterProps = (props: Record<string, unknown>, tag = ''): Record<string, unknown> => {
  const filtered: Record<string, unknown> = {}

  // OWN enumerable string keys, not `for...in`. `for...in` also walks the
  // prototype chain, while `copyOwn` reads an OWN descriptor — so an INHERITED
  // enumerable prop was iterated and then silently dropped, forwarding nothing
  // and reporting nothing. Own-only makes the two halves agree by construction
  // and matches the rest of the layer: `@pyreon/ui-core`'s `omit`/`pick` and
  // `@pyreon/core`'s `mergeProps`/`splitProps` are all own-key operations, and
  // a descriptor copy is an own-property concept in the first place (copying an
  // inherited accessor onto the target would silently sever the prototype link
  // and rebind its `this`).
  for (const key of Object.keys(props)) {
    // `as` is handled by styled. A `$`-prefixed prop is for styling, never an attribute.
    if (key !== 'as' && !isTransient(key) && forwards(key, tag)) copyOwn(props, filtered, key)
  }

  return filtered
}

/** The value of an accessor, or the value itself. */
const callIfFn = (value: ClassValue | (() => ClassValue)): ClassValue => (typeof value === 'function' ? value() : value)

/**
 * Build final props for a styled component in a single pass.
 * Combines className merging, ref injection, and prop filtering into one
 * allocation and one iteration.
 *
 * Copies own property DESCRIPTORS rather than values for forwarded
 * props — getter-shaped reactive props (compiler-emitted `_rp(() =>
 * signal())` converted to getters by `makeReactiveProps`) survive the
 * copy with their reactive subscription intact. A bare `result[key] =
 * rawProps[key]` fires the getter at setup time and stores a static
 * value, breaking signal-driven reactivity for any consumer that reads
 * `props.x` in a reactive scope downstream.
 *
 * `target` is the tag of a DOM element, or `false` for a component, which gets
 * every prop. `true` is a DOM element whose tag is not known: the attributes
 * that belong to some elements only (`label`, `color`) are then dropped.
 *
 * A function as `generatedCls` is called with every read of the class. With
 * `textClass` it is called once, when the user's class is not live either.
 */
export const buildProps = (
  rawProps: Record<string, any>,
  generatedCls: string | (() => string),
  target: string | boolean,
  customFilter?: (prop: string, tag: string) => boolean,
  textClass?: boolean,
): Record<string, any> => {
  const result: Record<string, any> = {}

  // The one merge: the generated class, then the user's own. `cx` reads the
  // user's value as a plain element does: text, a list, an object, a mix.
  const mergeClass = (): string => cx([callIfFn(generatedCls), callIfFn(rawProps.class || rawProps.className)])
  // A getter is a live class (`class={variant()}`, which the compiler wraps in
  // `_rp`), and so is a function (`class={() => variant()}`). Read here, at
  // setup, it would be frozen. As a getter it is read by the class binding of the
  // element, which then follows the signals in it. The getter asks for BOTH parts:
  // the first generated class, kept, would come back with the next change of the
  // user's class (#5430).
  const isLive = (key: string): boolean => {
    const own = Object.getOwnPropertyDescriptor(rawProps, key)

    return typeof (own?.get ?? own?.value) === 'function'
  }
  if (isLive('class') || isLive('className') || (!textClass && typeof generatedCls === 'function')) {
    Object.defineProperty(result, 'class', { enumerable: true, configurable: true, get: mergeClass })
  } else {
    const cls = mergeClass()
    if (cls) result.class = cls
  }

  const tag = `${target}`
  // Own keys only, for the same reason as in `filterProps`.
  for (const key of Object.keys(rawProps)) {
    if (key === 'as' || key === 'className' || key === 'class') continue
    // A DOM element takes what its `shouldForwardProp` lets through, or known
    // attributes. A component takes every prop. `$`-prefixed ones are for styling.
    const passes = target && customFilter ? customFilter(key, tag) : !isTransient(key) && (!target || forwards(key, tag))
    if (passes) copyOwn(rawProps, result, key)
  }

  return result
}
