import { lowerAttrName } from './url-guard'

/**
 * How an attribute is written: the tables and rules that `h()`, compiled
 * templates, hydration and the server share. The compiler writes literal
 * attributes itself and holds the names of `WORD_ATTR_RE` in each backend;
 * `attribute-table-identity.test.ts` keeps them equal.
 *
 * What the client uses is a pattern, not a table of names: every app carries it.
 */

/**
 * Attributes that take the WORDS `true` and `false`: `aria-*`, HTML's enumerated
 * attributes with those keywords, and SVG's `preserveAlpha`, in any spelling
 * (`aria-hidden`, `ariaHidden`, `spellCheck`). Their empty and their missing
 * state mean something else: `draggable=""` is "auto", and a missing
 * `spellcheck` leaves the choice to the browser. `value` is a text, and its DOM
 * property makes the same words of a boolean.
 */
export const WORD_ATTR_RE = /^(aria|(contenteditable|draggable|preservealpha|spellcheck|value|writingsuggestions)$)/i

/**
 * The value a JSX boolean writes: the word on an attribute that takes one, or
 * else the attribute's presence, `''` for `true` and `null` (no attribute) for
 * `false`.
 */
export function booleanAttr(name: string, value: boolean): string | null {
  if (WORD_ATTR_RE.test(name)) return String(value)

  return value ? '' : null
}

/**
 * Props that exist only as DOM properties: no attribute to write on the client
 * or to serialize on the server.
 */
export const PROPERTY_ONLY_PROPS: ReadonlySet<string> = new Set([
  'indeterminate',
  'currentTime',
  'playbackRate',
  'defaultPlaybackRate',
  'volume',
  'srcObject',
  'textContent',
  'innerText',
])

/**
 * The attribute names SVG keeps in camelCase: the HTML parser's "adjust SVG
 * attributes" table (HTML Standard, 13.2.6.5). The tokenizer lowercases every
 * name and then restores exactly these on SVG elements. A closed list, fixed by
 * the standard.
 */
export const SVG_CASED_ATTRS: ReadonlySet<string> = new Set([
  'attributeName', 'attributeType', 'baseFrequency', 'baseProfile', 'calcMode',
  'clipPathUnits', 'diffuseConstant', 'edgeMode', 'filterUnits', 'glyphRef',
  'gradientTransform', 'gradientUnits', 'kernelMatrix', 'kernelUnitLength', 'keyPoints',
  'keySplines', 'keyTimes', 'lengthAdjust', 'limitingConeAngle', 'markerHeight',
  'markerUnits', 'markerWidth', 'maskContentUnits', 'maskUnits', 'numOctaves', 'pathLength',
  'patternContentUnits', 'patternTransform', 'patternUnits', 'pointsAtX', 'pointsAtY',
  'pointsAtZ', 'preserveAlpha', 'preserveAspectRatio', 'primitiveUnits', 'refX', 'refY',
  'repeatCount', 'repeatDur', 'requiredExtensions', 'requiredFeatures', 'specularConstant',
  'specularExponent', 'spreadMethod', 'startOffset', 'stdDeviation', 'stitchTiles',
  'surfaceScale', 'systemLanguage', 'tableValues', 'targetX', 'targetY', 'textLength',
  'viewBox', 'viewTarget', 'xChannelSelector', 'yChannelSelector', 'zoomAndPan',
])

/**
 * The other names on an SVG element, which the same parser writes in lower
 * case: one that starts with a capital or holds more than letters
 * (`xlink:HREF`), and those that JSX spells in camelCase and SVG has in lower
 * case (`tabIndex`). For the client, which would else carry the table above.
 *
 * A camelCase name in neither list means nothing on an SVG element, and keeps
 * its case there. `jsx-attribute-names.types.test.ts` compares both lists with
 * the JSX types, so that a name the types accept is always in one of them.
 */
export const SVG_LOWERED_ATTR_RE =
  /^[A-Z]|[^A-Za-z]|^(accessK|auto[A-Z]|contentE|crossO|enterK|fetchP|formA|hrefL|inputM|item[A-Z]|popoverT|referrerP|spellC|tabI|xlinkH)/

/**
 * The attribute of a DOM property that is not just its name in lower case:
 * `htmlFor` is `for`, `httpEquiv` is `http-equiv`, `ariaExpanded` is
 * `aria-expanded`. `null` for every other name. `className` is not here: the
 * client's writer of `class` takes it before a name is asked for. Nor is
 * `acceptTypes`: a name the standards don't have is only lowercased.
 */
export function renamedAttr(name: string): string | null {
  if (name === 'htmlFor') return 'for'
  const dashed = name.replace(/^(accept(?=Charset$)|aria(?=[A-Z])|http(?=Equiv$))/, '$1-')

  return dashed === name ? null : lowerAttrName(dashed)
}
