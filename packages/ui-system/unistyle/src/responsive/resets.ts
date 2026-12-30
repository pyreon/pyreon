// Whether writing one CSS property can change the value of another: a
// shorthand sets its longhands (`background` → `background-size`), two
// shorthands can share a longhand (`border-top` and `border-color`), and a
// logical side is a physical one (`margin-inline-start` and `margin-left`).
//
// A name is read as its words plus the sides it names. Two properties are
// related when they begin with the same word, the words of one contain the
// words of the other, and their sides can meet. A wrong "yes" repeats a
// declaration, a wrong "no" loses one, so the rule leans towards yes.
// `resets.browser.test.ts` compares it with what Chromium does for every
// shorthand it knows.

const SIDE = /^(?:top|right|bottom|left|x|y|block|inline|start|end)$/
const LOGICAL = /^(?:block|inline|start|end)$/

// Names that do not say what they belong to.
const RENAMED: [RegExp, string][] = [
  [/^-(?:webkit|moz)-/, ''],
  [/^(?:top|right|bottom|left)$/, 'inset-$&'],
  [/^line-height$/, 'font-$&'],
  [/^(?:grid-)?(row-|column-)?gap$/, 'gap-$1'],
  [/^(align|justify)-(items|content|self)$/, 'place-$2-$1'],
  [/^column-(?:width|count|height|wrap)$/, 'columns-$&'],
  [/^(?:column|row)-rule/, 'rule'],
  [/^grid-(?:row|column)/, 'grid-area-$&'],
  [/^flex-(?:direction|wrap)$/, 'flex-flow-$&'],
  [/^((?:min-|max-|contain-intrinsic-)?)(width|height)$/, '$1size-$2'],
  // a corner belongs to two sides
  [/^border-(?:.*-)?radius$/, 'radius'],
  [/^corner-.*shape$/, 'corner'],
  [/^text-wrap/, 'white-space-$&'],
  [/^page-break/, 'break'],
  [/^(?:alignment-baseline|baseline-(?:shift|source))$/, 'vertical-align-$&'],
]

/** A property name, read once. The same property gives the same object. */
export interface PropertyName {
  name: string
  words: string[]
  sides: string[]
  logical: boolean
}

// Names repeat across every themed component, and there are a few hundred of
// them. The limit is for text that only looks like one.
const names = new Map<string, PropertyName>()

const read = (prop: string): PropertyName => {
  // a custom property is only itself
  if (prop.startsWith('--')) return { name: prop, words: [prop], sides: [], logical: false }
  let name = prop
  for (const [pattern, to] of RENAMED) name = name.replace(pattern, to)
  const words: string[] = []
  const sides: string[] = []
  for (const part of name.split('-')) {
    if (part) (SIDE.test(part) ? sides : words).push(part)
  }

  return { name: prop, words, sides, logical: sides.some((side) => LOGICAL.test(side)) }
}

export const propertyName = (prop: string): PropertyName => {
  let name = names.get(prop)
  if (!name) {
    if (names.size >= 2000) names.clear()
    names.set(prop, (name = read(prop)))
  }

  return name
}

const contains = (all: string[], some: string[]): boolean =>
  some.every((word) => all.includes(word))

const meet = (a: PropertyName, b: PropertyName): boolean =>
  a.logical ||
  b.logical ||
  !a.sides.length ||
  !b.sides.length ||
  a.sides.some((side) => b.sides.includes(side))

export const canReset = (a: PropertyName, b: PropertyName): boolean => {
  if (a === b) return true
  const first = a.words[0]
  const second = b.words[0]
  // A property and its shorthand begin with the same word: `color` is no part
  // of `background-color`.
  if (first !== second) return first === 'all' || second === 'all'

  return (contains(a.words, b.words) || contains(b.words, a.words)) && meet(a, b)
}
