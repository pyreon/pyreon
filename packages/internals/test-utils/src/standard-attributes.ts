/**
 * The attribute names of the HTML and SVG standards, and the keywords that the
 * HTML attributes take, for tests that must cover all of them. Event handler
 * attributes (`onclick`) and `aria-*` are left out.
 *
 * HTML: the attribute index of the HTML Living Standard
 * (https://html.spec.whatwg.org/multipage/indices.html#attributes-3).
 * SVG: the attribute index of SVG 2 (https://www.w3.org/TR/SVG2/attindex.html).
 * Both read in December 2026. When a standard adds a name, add it here: the
 * tests then show where it is missing.
 */

/** HTML attributes by element. `*` has the ones that every element takes. */
export const HTML_ATTRIBUTES = {
  '*': [
    'accesskey', 'autocapitalize', 'autocorrect', 'autofocus', 'class', 'contenteditable',
    'customelementregistry', 'dir', 'draggable', 'enterkeyhint', 'headingoffset', 'headingreset',
    'hidden', 'id', 'inert', 'inputmode', 'is', 'itemid', 'itemprop', 'itemref', 'itemscope',
    'itemtype', 'lang', 'nonce', 'popover', 'slot', 'spellcheck', 'style', 'tabindex', 'title',
    'translate', 'writingsuggestions',
  ],
  a: [
    'download', 'href', 'hreflang', 'ping', 'referrerpolicy', 'rel', 'target', 'type',
  ],
  abbr: [
    'title',
  ],
  area: [
    'alt', 'coords', 'download', 'href', 'ping', 'referrerpolicy', 'rel', 'shape', 'target',
  ],
  audio: [
    'autoplay', 'controls', 'crossorigin', 'loading', 'loop', 'muted', 'preload', 'src',
  ],
  base: [
    'href', 'target',
  ],
  bdo: [
    'dir',
  ],
  blockquote: [
    'cite',
  ],
  button: [
    'command', 'commandfor', 'disabled', 'form', 'formaction', 'formenctype', 'formmethod',
    'formnovalidate', 'formtarget', 'name', 'popovertarget', 'popovertargetaction', 'type',
    'value',
  ],
  canvas: [
    'height', 'width',
  ],
  col: [
    'span',
  ],
  colgroup: [
    'span',
  ],
  data: [
    'value',
  ],
  del: [
    'cite', 'datetime',
  ],
  details: [
    'name', 'open',
  ],
  dfn: [
    'title',
  ],
  dialog: [
    'closedby', 'open',
  ],
  embed: [
    'height', 'src', 'type', 'width',
  ],
  fieldset: [
    'disabled', 'form', 'name',
  ],
  form: [
    'accept-charset', 'action', 'autocomplete', 'enctype', 'method', 'name', 'novalidate',
    'target',
  ],
  iframe: [
    'allow', 'allowfullscreen', 'height', 'loading', 'name', 'referrerpolicy', 'sandbox', 'src',
    'srcdoc', 'width',
  ],
  img: [
    'alt', 'crossorigin', 'decoding', 'fetchpriority', 'height', 'ismap', 'loading',
    'referrerpolicy', 'sizes', 'src', 'srcset', 'usemap', 'width',
  ],
  input: [
    'accept', 'alpha', 'alt', 'autocomplete', 'checked', 'colorspace', 'dirname', 'disabled',
    'form', 'formaction', 'formenctype', 'formmethod', 'formnovalidate', 'formtarget', 'height',
    'list', 'max', 'maxlength', 'min', 'minlength', 'multiple', 'name', 'pattern', 'placeholder',
    'popovertarget', 'popovertargetaction', 'readonly', 'required', 'size', 'src', 'step',
    'switch', 'title', 'type', 'value', 'width',
  ],
  ins: [
    'cite', 'datetime',
  ],
  label: [
    'for',
  ],
  li: [
    'value',
  ],
  link: [
    'as', 'blocking', 'color', 'crossorigin', 'disabled', 'fetchpriority', 'href', 'hreflang',
    'imagesizes', 'imagesrcset', 'integrity', 'media', 'referrerpolicy', 'rel', 'sizes', 'title',
    'type',
  ],
  map: [
    'name',
  ],
  meta: [
    'charset', 'content', 'http-equiv', 'media', 'name',
  ],
  meter: [
    'high', 'low', 'max', 'min', 'optimum', 'value',
  ],
  object: [
    'data', 'form', 'height', 'name', 'type', 'width',
  ],
  ol: [
    'reversed', 'start', 'type',
  ],
  optgroup: [
    'disabled', 'label',
  ],
  option: [
    'disabled', 'label', 'selected', 'value',
  ],
  output: [
    'for', 'form', 'name',
  ],
  progress: [
    'max', 'value',
  ],
  q: [
    'cite',
  ],
  script: [
    'async', 'blocking', 'crossorigin', 'defer', 'fetchpriority', 'integrity', 'nomodule',
    'referrerpolicy', 'src', 'type',
  ],
  select: [
    'autocomplete', 'disabled', 'form', 'multiple', 'name', 'required', 'size',
  ],
  slot: [
    'name',
  ],
  source: [
    'height', 'media', 'sizes', 'src', 'srcset', 'type', 'width',
  ],
  style: [
    'blocking', 'media', 'title',
  ],
  td: [
    'colspan', 'headers', 'rowspan',
  ],
  template: [
    'for', 'shadowrootclonable', 'shadowrootcustomelementregistry', 'shadowrootdelegatesfocus',
    'shadowrootmode', 'shadowrootserializable', 'shadowrootslotassignment',
  ],
  textarea: [
    'autocomplete', 'cols', 'dirname', 'disabled', 'form', 'maxlength', 'minlength', 'name',
    'placeholder', 'readonly', 'required', 'rows', 'wrap',
  ],
  th: [
    'abbr', 'colspan', 'headers', 'rowspan', 'scope',
  ],
  time: [
    'datetime',
  ],
  track: [
    'default', 'kind', 'label', 'src', 'srclang',
  ],
  video: [
    'autoplay', 'crossorigin', 'height', 'loading', 'loop', 'muted', 'playsinline', 'poster',
    'preload', 'src', 'width',
  ],
} as const

/**
 * The keywords that the HTML index lists for an attribute, by element. `''` is
 * "the empty string" there. Some of these attributes take other text too, such
 * as `autocomplete` and `sandbox`.
 */
export const HTML_ATTRIBUTE_VALUES = {
  '*': {
    autocapitalize: ['on', 'off', 'none', 'sentences', 'words', 'characters'],
    autocorrect: ['on', 'off', ''],
    contenteditable: ['true', 'false', 'plaintext-only', ''],
    dir: ['ltr', 'rtl', 'auto'],
    draggable: ['true', 'false'],
    enterkeyhint: ['enter', 'done', 'go', 'next', 'previous', 'search', 'send'],
    hidden: ['until-found', 'hidden', ''],
    inputmode: ['none', 'text', 'tel', 'email', 'url', 'numeric', 'decimal', 'search'],
    popover: ['auto', 'manual', 'hint', ''],
    spellcheck: ['true', 'false', ''],
    translate: ['yes', 'no', ''],
    writingsuggestions: ['true', 'false', ''],
  },
  area: {
    shape: ['circle', 'default', 'poly', 'rect'],
  },
  audio: {
    crossorigin: ['anonymous', 'use-credentials', ''],
    loading: ['lazy', 'eager'],
    preload: ['none', 'metadata', 'auto', ''],
  },
  bdo: {
    dir: ['ltr', 'rtl'],
  },
  button: {
    command: [
      'toggle-popover', 'show-popover', 'hide-popover', 'close', 'request-close', 'show-modal',
    ],
    formenctype: ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'],
    formmethod: ['get', 'post', 'dialog'],
    popovertargetaction: ['toggle', 'show', 'hide'],
    type: ['submit', 'reset', 'button'],
  },
  dialog: {
    closedby: ['any', 'closerequest', 'none'],
  },
  form: {
    autocomplete: ['on', 'off'],
    enctype: ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'],
    method: ['get', 'post', 'dialog'],
  },
  iframe: {
    loading: ['lazy', 'eager'],
    sandbox: [
      'allow-downloads', 'allow-forms', 'allow-modals', 'allow-orientation-lock',
      'allow-pointer-lock', 'allow-popups', 'allow-popups-to-escape-sandbox', 'allow-presentation',
      'allow-same-origin', 'allow-scripts', 'allow-top-navigation',
      'allow-top-navigation-by-user-activation', 'allow-top-navigation-to-custom-protocols',
    ],
  },
  img: {
    crossorigin: ['anonymous', 'use-credentials', ''],
    decoding: ['sync', 'async', 'auto'],
    fetchpriority: ['auto', 'high', 'low'],
    loading: ['lazy', 'eager'],
  },
  input: {
    colorspace: ['limited-srgb', 'display-p3'],
    formenctype: ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'],
    formmethod: ['get', 'post', 'dialog'],
    popovertargetaction: ['toggle', 'show', 'hide'],
    step: ['any'],
  },
  link: {
    crossorigin: ['anonymous', 'use-credentials', ''],
    fetchpriority: ['auto', 'high', 'low'],
  },
  meta: {
    'http-equiv': [
      'content-type', 'default-style', 'refresh', 'x-ua-compatible', 'content-security-policy',
    ],
  },
  ol: {
    type: ['1', 'a', 'A', 'i', 'I'],
  },
  script: {
    crossorigin: ['anonymous', 'use-credentials', ''],
    fetchpriority: ['auto', 'high', 'low'],
    type: ['module', 'importmap', 'speculationrules'],
  },
  template: {
    shadowrootmode: ['open', 'closed'],
    shadowrootslotassignment: ['named', 'manual'],
  },
  textarea: {
    wrap: ['soft', 'hard'],
  },
  th: {
    scope: ['row', 'col', 'rowgroup', 'colgroup'],
  },
  track: {
    kind: ['subtitles', 'captions', 'descriptions', 'chapters', 'metadata'],
  },
  video: {
    crossorigin: ['anonymous', 'use-credentials', ''],
    loading: ['lazy', 'eager'],
    preload: ['none', 'metadata', 'auto', ''],
  },
} as const

/** SVG attributes, regular and presentation ones. */
export const SVG_ATTRIBUTES = [
  'accumulate', 'additive', 'alignment-baseline', 'amplitude', 'attributeName', 'autofocus',
  'azimuth', 'baseFrequency', 'baseline-shift', 'begin', 'bias', 'by', 'calcMode', 'class', 'clip',
  'clip-path', 'clip-rule', 'clipPathUnits', 'color', 'color-interpolation',
  'color-interpolation-filters', 'crossorigin', 'cursor', 'cx', 'cy', 'diffuseConstant',
  'direction', 'display', 'divisor', 'dominant-baseline', 'download', 'dur', 'dx', 'dy',
  'edgeMode', 'elevation', 'end', 'exponent', 'fill', 'fill-opacity', 'fill-rule', 'filter',
  'filterUnits', 'flood-color', 'flood-opacity', 'font-family', 'font-size', 'font-size-adjust',
  'font-stretch', 'font-style', 'font-variant', 'font-weight', 'fr', 'from', 'fx', 'fy',
  'glyph-orientation-horizontal', 'glyph-orientation-vertical', 'gradientTransform',
  'gradientUnits', 'height', 'href', 'hreflang', 'id', 'image-rendering', 'in', 'in2', 'intercept',
  'k1', 'k2', 'k3', 'k4', 'kernelMatrix', 'kernelUnitLength', 'keyPoints', 'keySplines',
  'keyTimes', 'lang', 'lengthAdjust', 'letter-spacing', 'lighting-color', 'limitingConeAngle',
  'marker-end', 'marker-mid', 'marker-start', 'markerHeight', 'markerUnits', 'markerWidth', 'mask',
  'mask-type', 'maskContentUnits', 'maskUnits', 'max', 'media', 'method', 'min', 'mode',
  'numOctaves', 'offset', 'opacity', 'operator', 'order', 'orient', 'origin', 'overflow',
  'paint-order', 'path', 'path-length', 'pathLength', 'patternContentUnits', 'patternTransform',
  'patternUnits', 'ping', 'playbackorder', 'pointer-events', 'points', 'pointsAtX', 'pointsAtY',
  'pointsAtZ', 'preserveAlpha', 'preserveAspectRatio', 'primitiveUnits', 'r', 'radius', 'refX',
  'refY', 'referrerpolicy', 'rel', 'repeatCount', 'repeatDur', 'requiredExtensions', 'restart',
  'result', 'role', 'rotate', 'scale', 'seed', 'shape-rendering', 'side', 'slope', 'spacing',
  'specularConstant', 'specularExponent', 'spreadMethod', 'startOffset', 'stdDeviation',
  'stitchTiles', 'stop-color', 'stop-opacity', 'stroke', 'stroke-dasharray', 'stroke-dashoffset',
  'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width',
  'style', 'surfaceScale', 'systemLanguage', 'tabindex', 'tableValues', 'target', 'targetX',
  'targetY', 'text-anchor', 'text-decoration', 'text-rendering', 'textLength', 'timelinebegin',
  'title', 'to', 'transform', 'transform-origin', 'type', 'unicode-bidi', 'values',
  'vector-effect', 'viewBox', 'visibility', 'width', 'word-spacing', 'writing-mode', 'x', 'x1',
  'x2', 'xChannelSelector', 'xlink:href', 'xlink:title', 'xml:space', 'y', 'y1', 'y2',
  'yChannelSelector', 'z',
] as const

/** The second spelling that the JSX types accept for an HTML attribute. */
export const CAMEL_CASE_SPELLING = {
  'accept-charset': 'acceptCharset',
  accesskey: 'accessKey',
  allowfullscreen: 'allowFullScreen',
  autocapitalize: 'autoCapitalize',
  autocomplete: 'autoComplete',
  autofocus: 'autoFocus',
  autoplay: 'autoPlay',
  closedby: 'closedBy',
  colspan: 'colSpan',
  commandfor: 'commandFor',
  contenteditable: 'contentEditable',
  crossorigin: 'crossOrigin',
  dirname: 'dirName',
  enctype: 'encType',
  enterkeyhint: 'enterKeyHint',
  fetchpriority: 'fetchPriority',
  formaction: 'formAction',
  formenctype: 'formEncType',
  formmethod: 'formMethod',
  formnovalidate: 'formNoValidate',
  formtarget: 'formTarget',
  'http-equiv': 'httpEquiv',
  imagesizes: 'imageSizes',
  imagesrcset: 'imageSrcSet',
  inputmode: 'inputMode',
  ismap: 'isMap',
  itemid: 'itemId',
  itemprop: 'itemProp',
  itemref: 'itemRef',
  itemscope: 'itemScope',
  itemtype: 'itemType',
  maxlength: 'maxLength',
  minlength: 'minLength',
  nomodule: 'noModule',
  novalidate: 'noValidate',
  playsinline: 'playsInline',
  popovertarget: 'popoverTarget',
  popovertargetaction: 'popoverTargetAction',
  readonly: 'readOnly',
  referrerpolicy: 'referrerPolicy',
  rowspan: 'rowSpan',
  shadowrootclonable: 'shadowRootClonable',
  shadowrootdelegatesfocus: 'shadowRootDelegatesFocus',
  shadowrootmode: 'shadowRootMode',
  shadowrootserializable: 'shadowRootSerializable',
  spellcheck: 'spellCheck',
  srcset: 'srcSet',
  tabindex: 'tabIndex',
  usemap: 'useMap',
} as const
