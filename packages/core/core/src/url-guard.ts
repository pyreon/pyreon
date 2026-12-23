// URL-attribute injection guard — single source of truth shared by BOTH
// renderers: `@pyreon/runtime-dom`'s client `setStaticProp` + DOMParser
// sanitizer, AND `@pyreon/runtime-server`'s SSR `renderProp`. Keeping the
// logic in one place is deliberate: the placeholder-stripping bug
// (`data:image/*` allowed on the client but stripped from SSG static HTML)
// was caused by the two renderers carrying independent copies that drifted.
// Pure string logic, zero deps — runs identically in the browser and Node.

/**
 * URL-bearing attributes guarded against `javascript:` / `vbscript:` / `data:` injection.
 * `xlink:href` is SVG's URL attribute — its qualified name is not `href`, so a
 * plain `href` check misses `<a xlink:href="javascript:…">` inside inline SVG
 * (clickable in every browser). Listing it here gives the h(),
 * compiled-template and SSR renderers and the sanitizer the same verdict from
 * the same set.
 */
export const URL_ATTRS = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'poster',
  'cite',
  'data',
  'xlink:href',
])

/**
 * An attribute name as the HTML parser and `setAttribute` read it: only ASCII
 * letters are lowercased. The guards here and the renderer's `foreignAttrName`
 * share it, so they read a name the same way.
 *
 * @internal
 */
export function lowerAttrName(name: string): string {
  return name.replace(/[A-Z]/g, (c) => c.toLowerCase())
}

/**
 * Is this prop a URL-bearing attribute, under EITHER spelling?
 *
 * `URL_ATTRS` holds ATTRIBUTE names, but every guard call site is handed the
 * JSX PROP name — and for `formaction` the two differ. `formAction` is an
 * advertised typed prop (`jsx-runtime.ts`), so the idiomatic TSX spelling was
 * the one that missed the set, while the lowercase spelling nobody writes was
 * guarded. Measured before this fix:
 *
 *   <button formAction="javascript:alert(1)">  ->  formaction="javascript:alert(1)"
 *   <button formaction="javascript:alert(1)">  ->  (blocked)
 *
 * and `formaction` overrides `<form action>`, which is in the set precisely
 * because `javascript:` executes on submit. Same shape as the `xlink:href`
 * drift: a guard keyed on one spelling of a thing that has several. Resolve
 * the name before asking, in ONE place, so no call site can key on the wrong
 * one again.
 */
export function isUrlAttr(key: string): boolean {
  if (URL_ATTRS.has(key)) return true
  // Only pay the lowercase when the key could differ — a camelCase alias is
  // the only way to miss, and almost every prop is already lowercase.
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i)
    if (c >= 65 && c <= 90) return URL_ATTRS.has(lowerAttrName(key))
  }
  return false
}

/**
 * Event-handler attribute names, lowercase. Nothing in Pyreon reads this list:
 * the rule is `isEventHandlerAttr`, by the form of the name. It is here because
 * the package's index exports it.
 */
export const EVENT_HANDLER_ATTRS = new Set([
  'onabort', 'onactivate', 'onafterprint', 'onanimationcancel', 'onanimationend',
  'onanimationiteration', 'onanimationstart', 'onappinstalled', 'onauxclick', 'onbeforecopy',
  'onbeforecut', 'onbeforeinput', 'onbeforeinstallprompt', 'onbeforeload', 'onbeforematch',
  'onbeforepaste', 'onbeforeprint', 'onbeforetoggle', 'onbeforeunload', 'onbeforexrselect',
  'onbegin', 'onblur', 'oncancel', 'oncanplay', 'oncanplaythrough', 'onchange', 'onclick',
  'onclose', 'oncommand', 'oncontentvisibilityautostatechange', 'oncontextlost', 'oncontextmenu',
  'oncontextrestored', 'oncopy', 'oncuechange', 'oncut', 'ondblclick', 'ondevicemotion',
  'ondeviceorientation', 'ondeviceorientationabsolute', 'ondrag', 'ondragend', 'ondragenter',
  'ondragexit', 'ondragleave', 'ondragover', 'ondragstart', 'ondrop', 'ondurationchange',
  'onemptied', 'onencrypted', 'onend', 'onended', 'onenterpictureinpicture', 'onerror', 'onfocus',
  'onfocusin', 'onfocusout', 'onformdata', 'onfullscreenchange', 'onfullscreenerror',
  'ongamepadconnected', 'ongamepaddisconnected', 'ongotpointercapture', 'onhashchange', 'oninput', 'oninstallresult',
  'oninvalid', 'onkeydown', 'onkeypress', 'onkeyup', 'onlanguagechange', 'onleavepictureinpicture',
  'onload', 'onloadeddata', 'onloadedmetadata', 'onloadstart', 'onlostpointercapture', 'onmessage',
  'onmessageerror', 'onmousedown', 'onmouseenter', 'onmouseleave', 'onmousemove', 'onmouseout',
  'onmouseover', 'onmouseup', 'onmousewheel', 'onmozfullscreenchange', 'onmozfullscreenerror',
  'onoffline', 'ononline', 'onorientationchange', 'onoverflow', 'onpagehide', 'onpagereveal',
  'onpageshow', 'onpageswap', 'onpaste', 'onpause', 'onplay', 'onplaying', 'onpointercancel',
  'onpointerdown', 'onpointerenter', 'onpointerleave', 'onpointermove', 'onpointerout',
  'onpointerover', 'onpointerrawupdate', 'onpointerup', 'onpopstate', 'onprogress', 'onratechange',
  'onrejectionhandled', 'onrepeat', 'onreset', 'onresize', 'onscroll', 'onscrollend',
  'onscrollsnapchange', 'onscrollsnapchanging', 'onsearch', 'onsecuritypolicyviolation', 'onseeked',
  'onseeking', 'onselect', 'onselectionchange', 'onselectstart', 'onslotchange', 'onstalled',
  'onstorage', 'onsubmit', 'onsuspend', 'ontimeupdate', 'ontoggle', 'ontouchcancel', 'ontouchend',
  'ontouchmove', 'ontouchstart', 'ontransitioncancel', 'ontransitionend', 'ontransitionrun',
  'ontransitionstart', 'onunderflow', 'onunhandledrejection', 'onunload', 'onvolumechange',
  'onwaiting', 'onwaitingforkey', 'onwebkitanimationend', 'onwebkitanimationiteration',
  'onwebkitanimationstart', 'onwebkitcurrentplaybacktargetiswirelesschanged',
  'onwebkitfullscreenchange', 'onwebkitfullscreenerror', 'onwebkitmouseforcechanged',
  'onwebkitmouseforcedown', 'onwebkitmouseforceup', 'onwebkitmouseforcewillbegin',
  'onwebkitneedkey', 'onwebkitplaybacktargetavailabilitychanged', 'onwebkitpresentationmodechanged',
  'onwebkittransitionend', 'onwheel', 'onzoom',
])

/**
 * An attribute name of the form `on` + letters, in any case, is an event
 * handler. The words in the pattern are the exceptions: ordinary attribute
 * names no engine compiles. A name with any other character in it (`on-click`,
 * `on:click`, `on1`) is ordinary data too, and so is `on`.
 *
 * A rule about the FORM and not a list or a question to the element
 * (`name in el`): the names differ per engine and change with every release.
 * All known handler names are letters only
 * (`event-handler-names.browser.test.tsx` runs them).
 *
 * `i` without `u`, so only ASCII letters count, as in an HTML attribute name.
 * `@pyreon/compiler` cannot import core and has the rule twice (`jsx.ts` and
 * `native/src/lib.rs`): `ssr-url-attrs-identity.test.ts` compares the three.
 */
const HANDLER_NAME_RE = /^on(?!(?:boarding|ce|demand|going|line|ly|screen|set|site|stage|to|tology|top|ward|yx)$)[a-z]+$/i

/**
 * Pyreon's own prop spelling, `on` + an uppercase letter (`onClick`,
 * `onScreen`). Case-SENSITIVE on purpose: it is a rule about one spelling, and
 * it wins over the ordinary words. An all-caps name (`ONLOAD`, `ONCE`) is a
 * plain attribute name, so it is read like its lowercase form.
 */
const CAMEL_HANDLER_RE = /^on[A-Z]/

/**
 * Is `key` an event-handler prop/attribute that must never be written as a
 * content attribute?
 *
 * ONE predicate for every sink: `h()`, spreads and hydration in the browser,
 * the compiled `_setAttr` and `_ssrAttrGen`, the server renderer and both of
 * `@pyreon/head`'s writers. It runs for every attribute of every element, so
 * the two letters are probed first (`| 32` lowercases an ASCII letter) and
 * other names never reach a pattern.
 *
 * Both spellings are refused: `onClick` is Pyreon's prop spelling, which
 * `setAttribute` would lowercase on an HTML element, and any other case is
 * HTML's spelling. A handler is a listener (`onClick={fn}`), never markup.
 */
export function isEventHandlerAttr(key: string): boolean {
  return (
    (key.charCodeAt(0) | 32) === 111 /* o */ &&
    (key.charCodeAt(1) | 32) === 110 /* n */ &&
    (CAMEL_HANDLER_RE.test(key) || HANDLER_NAME_RE.test(key))
  )
}

/**
 * `isEventHandlerAttr` for a sink that has the element: the same answer, except
 * for a custom element whose class defines an ordinary property of that name
 * (`onsale = false`). The value goes to that property, so it is not an
 * attribute. An event-handler property holds `null` until set and a function
 * after, so one of that shape is still refused.
 */
export function isElementEventHandlerAttr(el: Element, key: string): boolean {
  if (!isEventHandlerAttr(key)) return false
  if (CAMEL_HANDLER_RE.test(key) || !el.localName.includes('-') || !(key in el)) return true
  const v = (el as unknown as Record<string, unknown>)[key]

  return v === null || typeof v === 'function'
}

/**
 * Is `key` a DOM property that swaps the element ITSELF for new content
 * (`outerHTML`, `outerText`)? Neither can be a prop: a prop describes the
 * element it is on, and a renderer keeps updating the element it created. No
 * renderer writes one. `innerHTML`, `dangerouslySetInnerHTML` and
 * `textContent` are the props for content. The names are properties, so they
 * are case-sensitive.
 *
 * @internal Shared by `@pyreon/runtime-dom` + `@pyreon/runtime-server`.
 */
export function isElementReplacingProp(key: string): boolean {
  return key === 'outerHTML' || key === 'outerText'
}

/**
 * The names a CLIENT sink refuses on this element, whatever the value: the
 * element-replacing properties and the element's event-handler attributes.
 *
 * @internal
 */
export function isRefusedName(el: Element, key: string): boolean {
  return isElementReplacingProp(key) || isElementEventHandlerAttr(el, key)
}

/**
 * Characters that cannot appear in an attribute NAME without breaking out of
 * the attribute list — whitespace, `/`, `>`, `=`, quotes, `<`, and the C0/DEL
 * controls. A name containing one of these lets a spread of a user-keyed object
 * inject SIBLING attributes: `{ 'name x="y" onload': 'z' }` serializes as
 * `<meta name x="y" onload="z">`, i.e. two attributes the author never wrote,
 * one of them a handler.
 *
 * Here rather than in each serializer because there are two of them —
 * `@pyreon/runtime-server`'s `toAttrName` and `@pyreon/head`'s `serializeTag` —
 * and only the first had it. Same reason `URL_ATTRS` lives here: a guard
 * duplicated per renderer is a guard that drifts, and the one that drifted was
 * the one nobody remembered existed.
 */
// oxlint-disable-next-line no-control-regex
export const UNSAFE_ATTR_NAME_RE = /[\s/>="'<\u0000-\u001F\u007F]/

/**
 * Matches the `javascript:` / `vbscript:` / `data:` URI prefixes the guard
 * rejects by default. `vbscript:` executes only in legacy engines (IE/Trident),
 * but the scheme has no non-script meaning, so blocking it costs nothing — and
 * the lint rule `pyreon/no-script-url` and `@pyreon/router`'s redirect guard
 * already refuse it, so the RUNTIME guard was the one place that did not.
 */
export const UNSAFE_URL_RE = /^\s*(?:javascript|vbscript|data):/i

/**
 * True iff `url` is a `javascript:` / `vbscript:` / `data:` URI (after optional leading
 * whitespace) — i.e. `UNSAFE_URL_RE.test(url)`, but with a `charCodeAt(0)`
 * fast path that skips the regex for the overwhelmingly-common safe case.
 *
 * PROVABLY equivalent to the regex: a `^\s*(?:javascript|vbscript|data):` match
 * needs the first non-whitespace char to be `j`/`J` (javascript), `v`/`V`
 * (vbscript) or `d`/`D` (data). A first char in printable ASCII (33–126) is NOT
 * whitespace, so `\s*` matches nothing and the match must begin at index 0 —
 * impossible unless that char is `j`/`J`/`v`/`V`/`d`/`D`. So a printable-ASCII
 * first char that isn't one of those is DEFINITELY safe, no regex needed
 * (`http…`→`h`, `/…`, `#…`, `mailto:`→`m`, …).
 *
 * Conservative on the margins (correctness > a few ns): anything ≤32 (ASCII
 * whitespace/controls — leading whitespace the regex can skip) OR ≥127 (may be
 * UNICODE whitespace like ` `, which `\s` matches) OR `j`/`J`/`v`/`V`/`d`/`D`
 * falls through to the authoritative regex. `''` → `charCodeAt(0)` is `NaN`,
 * fails `> 32`, hits the regex → `false` (matches the regex). `(c | 32)`
 * lowercases an ASCII letter; within 33–126 only `j`/`J`→106, `v`/`V`→118 and
 * `d`/`D`→100.
 *
 * SECURITY: `javascript:`, `JavaScript:`, `  javascript:`, `vbscript:`, `\tdata:`,
 * ` javascript:`, `data:text/html` all still reach — and are still
 * rejected by — the regex. Additive; the guard's behavior is unchanged.
 */
/**
 * Strip every ASCII control and space, ANYWHERE in the string, before the
 * scheme test.
 *
 * This is not defensive tidying — it is what the browser does. The URL parser
 * removes tab and newline from the whole input and trims leading C0-or-space
 * before resolving a scheme, so `java\tscript:alert(1)`,
 * `java\nscript:alert(1)` and `\x01javascript:alert(1)` are all LIVE script
 * URLs. `UNSAFE_URL_RE` tolerates leading `\s*` only, so every one of them
 * read as safe and was emitted verbatim on all four render paths.
 *
 * The repo already knew this in two places and neither was this one:
 * `@pyreon/router`'s `redirect.ts` implements both WHATWG steps, and
 * `@pyreon/lint`'s `no-script-url` rule strips exactly this range with a
 * comment naming `java\tscript:` as the bypass. So the STATIC rule, which only
 * ever sees literals a developer typed, was strictly stronger than the RUNTIME
 * guard, which sees attacker-controlled values.
 *
 * Only the DECISION is normalized; the emitted value is untouched.
 */
// oxlint-disable-next-line no-control-regex
const URL_SCHEME_NOISE_RE = /[\u0000-\u0020]/g

export function isUnsafeUrl(url: string): boolean {
  const c = url.charCodeAt(0)
  // The fast path stays sound under normalization: stripping only removes
  // chars <= 32, so if the FIRST char is printable ASCII and not j/J/d/D it is
  // still the first char afterwards, and the string still cannot be
  // `javascript:`/`vbscript:`/`data:`. Normalizing costs nothing for the
  // common case.
  if (c > 32 && c < 127 && (c | 32) !== 106 && (c | 32) !== 118 && (c | 32) !== 100) return false
  return UNSAFE_URL_RE.test(url) || UNSAFE_URL_RE.test(url.replace(URL_SCHEME_NOISE_RE, ''))
}

// A `data:image/...` URI on an image-source attribute renders as a static,
// non-executing image — the framework's own imagePlugin ships exactly these as
// blur/color placeholders (`data:image/webp;base64,…`, `data:image/svg+xml,…`).
// Those contexts are safe, so the guard allows them while still blocking
// `data:text/html` on <iframe>/<object>/<embed>, `javascript:` everywhere, and
// scripted SVG.
// `srcset` is deliberately NOT here. It was, and the entry was DEAD: this set is
// only ever consulted from `isSafeImageDataUri`, which every caller reaches
// through `isUrlAttr`/`URL_ATTRS` — and `srcset` is not in `URL_ATTRS`, so no
// value with that key ever arrived. Finishing the wiring rather than deleting it
// was considered and rejected on the merits: a `srcset` value is a CANDIDATE
// LIST (`a.png 1x, b.png 2x`), so guarding it means splitting candidates rather
// than testing the string, and neither `javascript:` nor a scripted SVG executes
// from an image-candidate slot. If `srcset` is ever added to `URL_ATTRS`, add it
// back here at the same time — the candidate split is the prerequisite.
const IMAGE_SRC_ATTRS = new Set(['src', 'poster'])
const IMAGE_CONTEXT_TAGS = new Set(['img', 'source', 'video'])
// Raster image data URIs can never carry executable content — always safe.
const SAFE_RASTER_DATA_RE =
  /^\s*data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)\s*[;,]/i
const SVG_DATA_RE = /^\s*data:image\/svg\+xml\s*[;,]/i
// SVG loaded via <img> is sandboxed (scripts don't run), but we still reject
// SVGs carrying <script> or on*= handlers — defense in depth, and safe if the
// URI ever reaches a script-executing context.
// The separator before an `on*=` handler is `[\s/"']`, not `\s`. Requiring
// whitespace let two payloads through, both verified live against a real
// Chromium `DOMParser` in the HTML mode this check exists to defend
// ("safe if the URI ever reaches a script-executing context"):
//
//   <svg xmlns="…"/onload="alert(1)"/>      slash separator      -> was ALLOWED
//   <svg xmlns="…"/**/onload="alert(1)"/>   comment separator    -> was ALLOWED
//   <svg xmlns="…"onload="alert(1)"/>       NO separator at all  -> was ALLOWED
//
// The third is the one a separator-shaped mental model misses entirely: after a
// quoted attribute value the tokenizer is in after-attribute-value-quoted, and
// on anything other than whitespace / `/` / `>` it emits a parse error and
// RECOVERS into before-attribute-name — so the closing quote is itself a
// separator. Measured verdicts (`hasAttribute('onload')` after parsing):
// space/newline/tab/formfeed/`/`/`//`/`/**/`/quote-adjacent all LIVE, only `>`
// inert (the tag has already closed, so it is text).
const SVG_SCRIPT_RE = /<\s*script\b|[\s/"']on[a-z-]+\s*=/i

/**
 * True when `value` is an image `data:` URI on an image-source attribute
 * (`src` / `srcset` / `poster`) of an image-context element
 * (`<img>` / `<source>` / `<video>`) and therefore safe to write/emit despite
 * the guarded `data:` prefix.
 *
 * `tagName` is matched case-insensitively, so callers may pass either the DOM
 * `Element.tagName` (uppercase, `@pyreon/runtime-dom`) or a raw JSX tag string
 * (lowercase, `@pyreon/runtime-server`).
 *
 * Raster types (png/jpeg/webp/…) can't execute. SVG is allowed only when it
 * carries no `<script>` / `on*=` handlers (base64 and url-encoded payloads are
 * decoded and scanned; malformed payloads are treated as unsafe). Every other
 * `data:` URI — and any `data:` on a navigable/executing element (iframe,
 * object, anchor, …) — stays blocked.
 *
 * @internal Shared by `@pyreon/runtime-dom` + `@pyreon/runtime-server`.
 */
export function isSafeImageDataUri(tagName: string, key: string, value: string): boolean {
  if (!IMAGE_SRC_ATTRS.has(key) || !IMAGE_CONTEXT_TAGS.has(tagName.toLowerCase())) return false
  if (SAFE_RASTER_DATA_RE.test(value)) return true
  if (SVG_DATA_RE.test(value)) return !svgDataUriHasScript(value)
  return false
}

/**
 * The text of one attribute value, exactly as it will be written, or `null`
 * when it must not be written: THE decision about URL-bearing attributes, for
 * every sink (`h()` and compiled output on both renderers, the `innerHTML`
 * sanitizer, `@pyreon/head`, the compat layers).
 *
 * Whatever the value is (a string, an array, a `URL`, any object), it reaches
 * the attribute as text. So: convert once, decide on that string, and write
 * that string. A caller must write what this returns and never convert `value`
 * again, because an object may answer differently the second time.
 *
 * `null`, `undefined`, `true` and `false` are not text: presence rules, which
 * each renderer applies before it asks for a value's text. A sink that writes
 * to an ELEMENT asks `safeDomValue`, which knows them.
 *
 * Names that are not URL-bearing just get their text, so a sink can route all
 * of its attributes through here.
 *
 * @internal Shared by the packages that write attributes.
 */
export function safeAttrText(tagName: string, name: string, value: unknown): string | null {
  const text = String(value)
  return isUrlAttr(name) && isUnsafeUrl(text) && !isSafeImageDataUri(tagName, name, text) ? null : text
}

/**
 * `safeAttrText` for a write to an element: what may be written, or `null` when
 * the attribute must be absent (a refused URL, or a `null` value). An attribute
 * that is not URL-bearing, `undefined` and booleans come back as they are.
 *
 * Two values are not turned into their text:
 *  - a `TrustedScriptURL`, which a page that enforces Trusted Types requires on
 *    `<script src>`. Its text is judged, and it cannot change;
 *  - an OBJECT under `data` on a custom element: `data` is a URL on `<object>`,
 *    while there it is the element's data set, assigned as a property and never
 *    written as text (and too large to convert on every update).
 *
 * @internal
 */
export function safeDomValue(el: Element, name: string, value: unknown): unknown {
  if (
    value == null ||
    typeof value === 'boolean' ||
    !isUrlAttr(name) ||
    (name === 'data' && typeof value === 'object' && el.localName.includes('-'))
  )
    return value
  const text = safeAttrText(el.tagName, name, value)
  const { trustedTypes } = globalThis as { trustedTypes?: { isScriptURL(value: unknown): boolean } }

  return text !== null && trustedTypes?.isScriptURL(value) ? value : text
}

/** Decode an `image/svg+xml` data URI payload and test for executable content. */
function svgDataUriHasScript(uri: string): boolean {
  // The URL parser takes tabs and newlines out of a URL before anything reads it.
  const value = uri.replace(/[\t\n\r]/g, '')
  const comma = value.indexOf(',')
  if (comma === -1) return true // malformed — treat as unsafe
  const isBase64 = /; *base64/i.test(value.slice(0, comma))
  let payload = value.slice(comma + 1)
  if (isBase64) {
    try {
      payload = atob(payload)
    } catch {
      return true // undecodable base64 — treat as unsafe
    }
  } else {
    try {
      payload = decodeURIComponent(payload)
    } catch {
      // FAIL CLOSED, like the base64 branch two lines up.
      //
      // Keeping the raw still-encoded payload and scanning that was a bypass:
      // `SVG_SCRIPT_RE` matches `<script` and ` on…=`, neither of which appears
      // in `%3Cscript%3E`. So a single trailing `%` — enough to make
      // `decodeURIComponent` throw, and nothing else — took a payload from
      // BLOCKED to ALLOWED:
      //
      //   data:image/svg+xml,%3Cscript%3Ealert(1)%3C/script%3E   → blocked
      //   data:image/svg+xml,%3Cscript%3Ealert(1)%3C/script%3E%  → allowed
      //
      // The two branches disagreeing was the whole defect, and this function's
      // own docstring already promised the base64 branch's behaviour for both
      // ("malformed payloads are treated as unsafe").
      return true
    }
  }
  return SVG_SCRIPT_RE.test(payload)
}
