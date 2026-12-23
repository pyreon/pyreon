/**
 * HTML prop filtering. Prevents unknown props from being forwarded to DOM
 * elements (which causes warnings). Props starting with `$` are
 * transient (styling-only) and are always filtered out.
 */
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
const forwards = (key: string, tag: string): boolean => {
  const on = FORWARDED[key]
  if (on === true) return true
  // `on` and a capital letter is an event handler. Not a list of names, so
  // `onToggle` on `<details>` and a custom event pass like on the plain element.
  if (key.startsWith('on') && key.charCodeAt(2) < 91 /* after 'Z' */) return true

  // A name with a dash is always an attribute: `data-*`, `aria-*`, `stroke-width`.
  return key.includes('-') || on?.test(tag) === true
}

/**
 * Keeps the props that a DOM element takes: the attributes of the HTML
 * standard, event handlers, `data-*` and `aria-*`. Drops unknown and
 * `$`-prefixed props. Pass the `tag` to also keep the attributes that belong to
 * some elements only, such as `label` on `<option>`.
 */
export const filterProps = (props: Record<string, unknown>, tag = ''): Record<string, unknown> => {
  const filtered: Record<string, unknown> = {}

  // Descriptor-copy, NOT value-copy (`filtered[key] = props[key]`): a
  // getter-shaped reactive `_rp` prop (what the compiler emits for
  // `<X title={sig()} />`) is FIRED and frozen to its current value by a value
  // read at copy time. Copying the descriptor preserves the live getter, so a
  // consumer using `filterProps` to forward props keeps reactivity — mirrors
  // `buildProps.copyDescriptor` on the internal render path, and matches what
  // the manifest documents this helper as doing. Static props are unaffected
  // (a data descriptor copies identically).
  //
  // `configurable: true` is FORCED on the copy: a source descriptor created by
  // `Object.defineProperty` without an explicit flag is non-configurable, and
  // preserving that makes the copied key impossible to redefine downstream
  // (`TypeError: Cannot redefine property`). Mirrors `mergeProps` in
  // `@pyreon/core`, which forces it for the same reason.
  const keep = (key: string): void => {
    const d = Object.getOwnPropertyDescriptor(props, key)
    /* v8 ignore next -- `Object.keys` guarantees an own descriptor; only an
       exotic Proxy whose ownKeys/getOwnPropertyDescriptor disagree gets here */
    if (!d) return
    _copyProp(filtered, key, d)
  }

  // OWN enumerable string keys, not `for...in`. `for...in` also walks the
  // prototype chain, while `keep` reads an OWN descriptor — so an INHERITED
  // enumerable prop was iterated and then silently dropped, forwarding nothing
  // and reporting nothing. Own-only makes the two halves agree by construction
  // and matches the rest of the layer: `@pyreon/ui-core`'s `omit`/`pick` and
  // `@pyreon/core`'s `mergeProps`/`splitProps` are all own-key operations, and
  // a descriptor copy is an own-property concept in the first place (copying an
  // inherited accessor onto the target would silently sever the prototype link
  // and rebind its `this`).
  for (const key of Object.keys(props)) {
    // Skip transient props ($-prefixed) — used for styling-only props
    if (key.charCodeAt(0) === 36) continue // '$'

    // Skip `as` prop — handled separately by styled
    if (key === 'as') continue

    if (forwards(key, tag)) keep(key)
  }

  return filtered
}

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
 */
export const buildProps = (
  rawProps: Record<string, any>,
  generatedCls: string,
  target: string | boolean,
  customFilter?: (prop: string) => boolean,
): Record<string, any> => {
  const result: Record<string, any> = {}

  // Merge generated + user className.
  //
  // **Reactive contract** — when the user passes a signal-driven class
  // (`class={() => variant()}` via the compiler's `_rp(() => …)`
  // wrapping → `makeReactiveProps` getter descriptor), value-reading
  // `rawProps.class` here fires the getter ONCE at setup time, captures
  // the snapshot, and merges it into a STATIC string. Downstream
  // `applyProp` then sees a plain string and writes it once; the DOM
  // never updates on signal change.
  //
  // Detect getter-shaped class / className and wrap the merge in a
  // getter that re-reads + re-composes on every access. The string we
  // emit then carries the reactive subscription through to applyProp,
  // which DOES re-fire its renderEffect on getter access via the
  // descriptor it sees here. Static (data-descriptor) class still
  // takes the simple value-merge fast path.
  const classDesc =
    Object.getOwnPropertyDescriptor(rawProps, 'class') ??
    Object.getOwnPropertyDescriptor(rawProps, 'className')
  if (classDesc?.get) {
    const getUserCls = classDesc.get
    Object.defineProperty(result, 'class', {
      enumerable: true,
      configurable: true,
      get() {
        const uc = getUserCls.call(rawProps)
        if (generatedCls) return uc ? `${generatedCls} ${uc}` : generatedCls
        return uc ?? ''
      },
    })
  } else {
    const userCls = rawProps.class || rawProps.className
    if (generatedCls) {
      result.class = userCls ? `${generatedCls} ${userCls}` : generatedCls
    } else if (userCls) {
      result.class = userCls
    }
  }

  // Helper: copy a prop's OWN descriptor (preserves getters) into result,
  // forcing `configurable: true` so the copied key stays redefinable
  // downstream — see the same note on `filterProps.keep` above.
  const copyDescriptor = (key: string): void => {
    const d = Object.getOwnPropertyDescriptor(rawProps, key)
    /* v8 ignore next -- `Object.keys` guarantees an own descriptor; only an
       exotic Proxy whose ownKeys/getOwnPropertyDescriptor disagree gets here */
    if (!d) return
    _copyProp(result, key, d)
  }

  // Component target — forward all props except as/className/class and $-prefixed.
  // Own keys only — same reason as `filterProps` above: `copyDescriptor` reads an
  // OWN descriptor, so `for...in` would enumerate inherited props and drop them.
  if (!target) {
    for (const key of Object.keys(rawProps)) {
      if (key === 'as' || key === 'className' || key === 'class') continue
      if (key.charCodeAt(0) === 36) continue // $-prefixed transient
      copyDescriptor(key)
    }
    return result
  }

  // DOM element with custom shouldForwardProp
  if (customFilter) {
    for (const key of Object.keys(rawProps)) {
      if (key === 'as' || key === 'className' || key === 'class') continue
      if (customFilter(key)) copyDescriptor(key)
    }
    return result
  }

  // DOM element with default filtering
  for (const key of Object.keys(rawProps)) {
    if (key === 'as' || key === 'className' || key === 'class') continue
    if (key.charCodeAt(0) === 36) continue // $-prefixed transient
    if (forwards(key, typeof target === 'string' ? target : '')) copyDescriptor(key)
  }
  return result
}
