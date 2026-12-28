/**
 * One table for the URL and event-handler attribute guard, run against every
 * place that writes an attribute: the server and the browser, `h()` and
 * compiled output, and `@pyreon/head`. The guard's whole contract is that they
 * all write the same thing, so none of them has a table of its own.
 */

export interface UrlValueCase {
  name: string
  /** A new value for each use, plus how many times it was converted to a string (`null` for a primitive). */
  make: () => { value: unknown; conversions: (() => number) | null }
  /** The text the attribute gets, or `null` for "no attribute". */
  written: string | null
}

const plain = (name: string, make: () => unknown, written: string | null): UrlValueCase => ({
  name,
  make: () => ({ value: make(), conversions: null }),
  written,
})

/** An object whose n-th conversion gives `answers[n]`, the last one repeating. */
const answering = (name: string, key: 'toString' | typeof Symbol.toPrimitive, answers: string[], written: string | null): UrlValueCase => ({
  name,
  make: () => {
    let count = 0
    const answer = (): string => answers[Math.min(count++, answers.length - 1)] as string

    return { value: { [key]: answer }, conversions: () => count }
  },
  written,
})

const SCRIPT = 'javascript:void 0'

/** What each value becomes on a URL attribute that navigates or loads a document. */
export const URL_VALUE_CASES: readonly UrlValueCase[] = [
  // Strings, as the URL parser reads them.
  plain('a script URL', () => SCRIPT, null),
  plain('upper case', () => 'JAVASCRIPT:void 0', null),
  plain('mixed case', () => 'JaVaScRiPt:void 0', null),
  plain('leading spaces', () => `  ${SCRIPT}`, null),
  plain('a leading control character', () => `\u0001${SCRIPT}`, null),
  plain('a tab inside the scheme', () => 'java\tscript:void 0', null),
  plain('a newline inside the scheme', () => 'java\nscript:void 0', null),
  plain('a carriage return before the colon', () => 'javascript\r:void 0', null),
  plain('vbscript', () => 'vbscript:x', null),
  plain('a data document', () => 'data:text/html,x', null),
  plain('a data image, which only an image element may load', () => 'data:image/png;base64,AAAA', null),

  // Values that become a string on the way out.
  plain('an array of one', () => [SCRIPT], null),
  plain('a nested array', () => [[[SCRIPT]]], null),
  plain('an array of several', () => [SCRIPT, 'x'], null),
  plain('an array with the scheme split over case and space', () => [' JavaScript:void 0'], null),
  plain('a String object', () => Object(SCRIPT), null),
  answering('an object with toString', 'toString', [SCRIPT], null),
  answering('an object with Symbol.toPrimitive', Symbol.toPrimitive, [SCRIPT], null),

  // Converted once: the text that was judged is the text that is written.
  answering('an object that answers differently later', 'toString', ['/first', SCRIPT], '/first'),
  answering('an object that is refused on its first answer', 'toString', [SCRIPT, '/second'], null),

  // Everything else is written as its text.
  plain('a path', () => '/ok', '/ok'),
  plain('an absolute URL', () => 'https://a.test/x?next=javascript:', 'https://a.test/x?next=javascript:'),
  plain('a fragment', () => '#javascript:', '#javascript:'),
  plain('mailto', () => 'mailto:a@a.test', 'mailto:a@a.test'),
  plain('an empty string', () => '', ''),
  plain('an array holding a path', () => ['/ok'], '/ok'),
  plain('an array of paths', () => ['/a', '/b'], '/a,/b'),
  plain('a String object holding a path', () => Object('/ok'), '/ok'),
  answering('an object giving a path', 'toString', ['/ok'], '/ok'),
  plain('a URL object', () => new URL('https://a.test/x'), 'https://a.test/x'),
  plain('a number', () => 5, '5'),
  plain('null', () => null, null),
  plain('undefined', () => undefined, null),
  plain('false', () => false, null),
  plain('true, which is presence', () => true, ''),
]

export interface UrlSite {
  tag: string
  /** The JSX prop. */
  prop: string
  /** The attribute it is written as. */
  attr: string
  svg?: true
}

/** Every URL attribute, on an element that uses it. */
export const URL_SITES: readonly UrlSite[] = [
  { tag: 'a', prop: 'href', attr: 'href' },
  { tag: 'iframe', prop: 'src', attr: 'src' },
  { tag: 'form', prop: 'action', attr: 'action' },
  { tag: 'button', prop: 'formaction', attr: 'formaction' },
  { tag: 'button', prop: 'formAction', attr: 'formaction' },
  { tag: 'object', prop: 'data', attr: 'data' },
  { tag: 'blockquote', prop: 'cite', attr: 'cite' },
  { tag: 'a', prop: 'xlink:href', attr: 'xlink:href', svg: true },
  { tag: 'a', prop: 'href', attr: 'href', svg: true },
]

/** On an image element a data image is a picture, not a document. */
export const IMAGE_VALUE_CASES: readonly UrlValueCase[] = [
  plain('a data image', () => 'data:image/png;base64,AAAA', 'data:image/png;base64,AAAA'),
  plain('an array holding a data image', () => ['data:image/png;base64,AAAA'], 'data:image/png;base64,AAAA'),
  plain('a script URL', () => SCRIPT, null),
  plain('an array holding a script URL', () => [SCRIPT], null),
  plain('a data document', () => 'data:text/html,x', null),
  plain('an array holding a data document', () => ['data:text/html,x'], null),
  plain('a plain SVG', () => 'data:image/svg+xml,<svg></svg>', 'data:image/svg+xml,<svg></svg>'),
  plain('an SVG with a script, a newline in the tag name', () => 'data:image/svg+xml,<svg><scr\nipt></svg>', null),
  plain('an SVG with a script, base64 after a space', () => `data:image/svg+xml; base64,${btoa('<svg><script></svg>')}`, null),
]

/** Properties of `<a>` and `<area>` that rewrite `href`. They are ordinary attribute names, on every renderer. */
export const LINK_URL_PARTS = [
  'protocol', 'username', 'password', 'host', 'hostname', 'port', 'pathname', 'search', 'hash',
] as const

/** `on*` attribute names: `written` says whether the name is ordinary data. */
export const HANDLER_NAME_CASES: readonly { name: string; written: boolean }[] = [
  { name: 'onclick', written: false },
  { name: 'ONCLICK', written: false },
  { name: 'Onclick', written: false },
  { name: 'oNcLiCk', written: false },
  { name: 'onClick', written: false },
  { name: 'ONLOAD', written: false },
  { name: 'once', written: true },
  { name: 'onyx', written: true },
  { name: 'on-click', written: true },
]

/** Elements for the spellings below: SVG ones that hold an address or load one, and two HTML ones. */
export const SPELLING_SITES: readonly { tag: string; svg: boolean }[] = [
  { tag: 'a', svg: true },
  { tag: 'image', svg: true },
  { tag: 'use', svg: true },
  { tag: 'animate', svg: true },
  { tag: 'a', svg: false },
  { tag: 'button', svg: false },
]

/**
 * Names in another case than the attribute's. The guard reads a name without its
 * case, in whatever case the attribute is written then. `attr` is what the
 * client writes for a path (`null` for a handler, which is no attribute), and
 * `url` says whether a script URL is refused there. `xlinkHref` is a name that
 * no browser reads, so it is ordinary text.
 */
export const NAME_SPELLINGS: readonly { name: string; attr: string | null; url: boolean }[] = [
  { name: 'HREF', attr: 'href', url: true },
  { name: 'xlink:HREF', attr: 'xlink:href', url: true },
  { name: 'formAction', attr: 'formaction', url: true },
  { name: 'xlinkHref', attr: 'xlinkhref', url: false },
  { name: 'onLoad', attr: null, url: false },
  { name: 'ONLOAD', attr: null, url: false },
]

/**
 * Attribute names a browser compiles into an event handler: those of the
 * specifications, and those found by running about 2,300 names in Chromium,
 * Firefox and WebKit (2026-12-23). Test data, not a source of truth: the rule is
 * `isEventHandlerAttr`, by the form of the name.
 */
export const HANDLER_NAMES: readonly string[] = [
  'onabort', 'onactivate', 'onafterprint', 'onanimationcancel', 'onanimationend', 'onanimationiteration',
  'onanimationstart', 'onappinstalled', 'onautocomplete', 'onautocompleteerror', 'onauxclick', 'onbeforecopy',
  'onbeforecut', 'onbeforefilter', 'onbeforeinput', 'onbeforeinstallprompt', 'onbeforeload', 'onbeforematch',
  'onbeforepaste', 'onbeforeprint', 'onbeforetoggle', 'onbeforeunload', 'onbeforexrselect', 'onbegin',
  'onblur', 'oncancel', 'oncanplay', 'oncanplaythrough', 'onchange', 'onclick', 'onclose', 'oncommand',
  'oncontentvisibilityautostatechange', 'oncontextlost', 'oncontextmenu', 'oncontextrestored', 'oncopy',
  'oncuechange', 'oncut', 'ondblclick', 'ondevicemotion', 'ondeviceorientation',
  'ondeviceorientationabsolute', 'ondrag', 'ondragend', 'ondragenter', 'ondragexit', 'ondragleave',
  'ondragover', 'ondragstart', 'ondrop', 'ondurationchange', 'onelementgeometryupdate', 'onemptied',
  'onencrypted', 'onend', 'onended', 'onenterpictureinpicture', 'onerror', 'onfocus', 'onfocusin',
  'onfocusout', 'onformdata', 'onfullscreenchange', 'onfullscreenerror', 'ongamepadconnected',
  'ongamepaddisconnected', 'ongesturechange', 'ongestureend', 'ongesturestart', 'ongotpointercapture',
  'onhashchange', 'oninput', 'oninstallresult', 'oninvalid', 'onkeydown', 'onkeypress', 'onkeyup',
  'onlanguagechange', 'onleavepictureinpicture', 'onload', 'onloadeddata', 'onloadedmetadata', 'onloadend',
  'onloadstart', 'onlocation', 'onlostpointercapture', 'onmessage', 'onmessageerror', 'onmousedown',
  'onmouseenter', 'onmouseleave', 'onmouselongtap', 'onmousemove', 'onmouseout', 'onmouseover', 'onmouseup',
  'onmousewheel', 'onmozfullscreenchange', 'onmozfullscreenerror', 'onmozorientationchange',
  'onmozpointerlockchange', 'onmozpointerlockerror', 'onoffline', 'ononline', 'onorientationchange',
  'onoverflow', 'onpagehide', 'onpagereveal', 'onpageshow', 'onpageswap', 'onpaint', 'onpaste', 'onpause',
  'onplay', 'onplaying', 'onpointercancel', 'onpointerdown', 'onpointerenter', 'onpointerleave',
  'onpointerlockchange', 'onpointerlockerror', 'onpointermove', 'onpointerout', 'onpointerover',
  'onpointerrawupdate', 'onpointerup', 'onpopstate', 'onprogress', 'onpromptaction', 'onpromptdismiss',
  'onratechange', 'onrejectionhandled', 'onrepeat', 'onreset', 'onresize', 'onscroll', 'onscrollend',
  'onscrollsnapchange', 'onscrollsnapchanging', 'onsearch', 'onsecuritypolicyviolation', 'onseeked',
  'onseeking', 'onselect', 'onselectionchange', 'onselectstart', 'onslotchange', 'onstalled', 'onstorage',
  'onstream', 'onsubmit', 'onsuspend', 'ontimeupdate', 'ontimezonechange', 'ontoggle', 'ontouchcancel',
  'ontouchend', 'ontouchforcechange', 'ontouchmove', 'ontouchstart', 'ontransitioncancel', 'ontransitionend',
  'ontransitionrun', 'ontransitionstart', 'onunderflow', 'onunhandledrejection', 'onunload',
  'onvalidationstatuschange', 'onvolumechange', 'onwaiting', 'onwaitingforkey', 'onwebkitanimationend',
  'onwebkitanimationiteration', 'onwebkitanimationstart', 'onwebkitbeginfullscreen',
  'onwebkitcurrentplaybacktargetiswirelesschanged', 'onwebkitendfullscreen', 'onwebkitfullscreenchange',
  'onwebkitfullscreenerror', 'onwebkitkeyadded', 'onwebkitkeyerror', 'onwebkitkeymessage',
  'onwebkitmouseforcechanged', 'onwebkitmouseforcedown', 'onwebkitmouseforceup',
  'onwebkitmouseforcewillbegin', 'onwebkitneedkey', 'onwebkitplaybacktargetavailabilitychanged',
  'onwebkitpresentationmodechanged', 'onwebkittransitionend', 'onwheel', 'onzoom',
]

/** Names of the same form that are ordinary words, and are written. */
export const ORDINARY_ON_NAMES: readonly string[] = [
  'once', 'online', 'only', 'onboarding', 'ondemand', 'ongoing', 'onscreen', 'onset', 'onsite', 'onstage',
  'onto', 'ontology', 'ontop', 'onward', 'onyx',
]

/** Every spelling and every other form of a name that starts with "on", and whether it is an event handler. */
export const ON_NAME_FORMS: readonly (readonly [name: string, handler: boolean])[] = [
  ['onclick', true],
  ['onClick', true],
  ['ONCLICK', true],
  ['oNcLiCk', true],
  ['OnClick', true],
  ['onsomethingnew', true],
  ['onAnything', true],
  // Pyreon's prop spelling wins over the word, and over the rest of the name.
  ['onScreen', true],
  ['onLine', true],
  ['onItem-selected', true],
  ['ONCE', false],
  ['Online', false],
  ['on', false],
  ['ON', false],
  ['on-click', false],
  ['ON-CLICK', false],
  ['on:click', false],
  ['on_click', false],
  ['on1', false],
  ['onclick2', false],
  ['one-time', false],
  ['xlink:onclick', false],
  ['data-onclick', false],
  // Only ASCII letters count.
  ['on\u212Aeydown', false],
  ['oncl\u0131ck', false],
  ['oncl\u0130ck', false],
  ['on\u017Fubmit', false],
  ['\u00F6nclick', false],
]
