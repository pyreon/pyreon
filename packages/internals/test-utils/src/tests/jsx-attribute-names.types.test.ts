/**
 * The JSX types accept every attribute of the HTML and SVG standards, in the
 * spelling of the standard and in the camelCase one. `tsc --noEmit` is the
 * check: a missing name fails `typecheck` with an error that has the name,
 * such as `Type 'true' is not assignable to type '"input.alpha"'`.
 */
import { SVG_CASED_ATTRS, SVG_LOWERED_ATTR_RE } from '@pyreon/core/internal'
import type {} from '@pyreon/core/jsx-runtime'
import { describe, expect, it } from 'vitest'
import type { CAMEL_CASE_SPELLING, HTML_ATTRIBUTE_VALUES, HTML_ATTRIBUTES } from '../standard-attributes'
import { SVG_ATTRIBUTES } from '../standard-attributes'

type Elements = JSX.IntrinsicElements
/** The declared tags, without the fallback for custom elements. */
type KnownTag = keyof { [Tag in keyof Elements as string extends Tag ? never : Tag]: true }
type MissingTag = Exclude<keyof HTMLElementTagNameMap | keyof SVGElementTagNameMap, KnownTag>
type Html = typeof HTML_ATTRIBUTES
type Camel = typeof CAMEL_CASE_SPELLING

/** `true` when nothing is missing, else the missing names. */
type Complete<Missing> = [Missing] extends [never] ? true : Missing

type MissingOn<Tag extends keyof Elements, Name extends string> = `${Tag}.${Exclude<Name, keyof Elements[Tag]>}`

/** The names of the standard that an HTML element does not accept. */
type MissingHtml = {
  [Tag in Exclude<keyof Html, '*'>]: MissingOn<Tag, Html[Tag][number]>
}[Exclude<keyof Html, '*'>]

/** The same for the camelCase spelling. */
type CamelOf<Name> = Name extends keyof Camel ? Camel[Name] : never

type MissingCamel = {
  [Tag in Exclude<keyof Html, '*'>]: MissingOn<Tag, CamelOf<Html[Tag][number]>>
}[Exclude<keyof Html, '*'>]

/** Every HTML element takes the global attributes. Only the names, so the error stays short. */
type HtmlTag = Exclude<KnownTag & keyof HTMLElementTagNameMap, keyof SVGElementTagNameMap>
type MissingGlobal = { [Tag in HtmlTag]: Exclude<Html['*'][number] | CamelOf<Html['*'][number]>, keyof Elements[Tag]> }[HtmlTag]

/** Every SVG element takes the names of the SVG standard. */
type SvgTag = Exclude<KnownTag & keyof SVGElementTagNameMap, keyof HTMLElementTagNameMap>
type MissingSvg = { [Tag in SvgTag]: Exclude<(typeof SVG_ATTRIBUTES)[number], keyof Elements[Tag]> }[SvgTag]

/** The camelCase names that an SVG element takes and that the HTML parser writes in lower case. */
const SVG_LOWERED_NAMES = [
  'accessKey', 'autoCapitalize', 'autoFocus', 'contentEditable', 'enterKeyHint', 'inputMode', 'itemId', 'itemProp', 'itemRef',
  'itemScope', 'itemType', 'popoverTarget', 'popoverTargetAction', 'spellCheck', 'tabIndex',
] as const

/** The same for names that the types take on HTML elements only, or not at all. */
const LOWERED_WITHOUT_TYPE = ['crossOrigin', 'fetchPriority', 'formAction', 'hrefLang', 'referrerPolicy', 'xlinkHref']

/** Names of SVG 1.1 that the parser still knows and SVG 2 has dropped. */
const ONLY_IN_SVG_1 = ['attributeType', 'baseProfile', 'glyphRef', 'requiredFeatures', 'viewTarget', 'zoomAndPan']

/** Names with a capital letter, without event handlers and names of the `data-*` and `xlink:*` kind. */
type Cased<Name> = Name extends `on${string}` | `${string}-${string}` | `${string}:${string}` ? never : Name extends Lowercase<Name & string> ? never : Name
type CasedOnSvg = { [Tag in SvgTag]: Cased<keyof Elements[Tag]> }[SvgTag]
type LoweredOnSvg = (typeof SVG_LOWERED_NAMES)[number]
/** Props that are not written as an attribute of their name. */
type NoAttribute = 'className' | 'dangerouslySetInnerHTML' | 'innerHTML'
/** Accepted on an SVG element, but in neither list: the client could not know its case. */
type CaseUnknown = Exclude<CasedOnSvg, Cased<(typeof SVG_ATTRIBUTES)[number]> | LoweredOnSvg | NoAttribute>

type Values = typeof HTML_ATTRIBUTE_VALUES
/** The element that stands for the global attributes. */
type TagOf<Key> = Key extends '*' ? 'div' : Key

/** The keywords of the standard that an attribute does not take. */
type MissingValue = {
  [Key in keyof Values]: {
    [Name in keyof Values[Key] & string]: Values[Key][Name] extends readonly (infer Word extends string)[]
      ? `${Key}.${Name}="${Exclude<Word, Elements[TagOf<Key> & KnownTag][Name & keyof Elements[TagOf<Key> & KnownTag]]>}"`
      : never
  }[keyof Values[Key] & string]
}[keyof Values]

/** A keyword listed for an attribute that the list of names does not have. */
type ValueWithoutName = { [Key in keyof Values]: Exclude<keyof Values[Key], Html[Key][number]> }[keyof Values]

/** Attributes with keywords that also take other text, so a wrong word is not an error. */
type OpenText = 'autocomplete' | 'command' | 'enctype' | 'formenctype' | 'formmethod' | 'http-equiv' | 'sandbox' | 'step' | 'script.type'

/** Closed sets of keywords that accept a word which is not in the standard. */
type AcceptsWrongWord = {
  [Key in keyof Values]: {
    [Name in Exclude<keyof Values[Key] & string, OpenText>]: 'no-such-word' extends Elements[TagOf<Key> & KnownTag][Name & keyof Elements[TagOf<Key> & KnownTag]]
      ? `${Key}.${Name}` extends OpenText
        ? never
        : `${Key}.${Name}`
      : never
  }[Exclude<keyof Values[Key] & string, OpenText>]
}[keyof Values]

/** Both spellings of a name take the same values. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

type DifferentTypes = {
  [Tag in Exclude<keyof Html, '*'>]: {
    [Name in Html[Tag][number] & keyof Camel & keyof Elements[Tag]]: Camel[Name] extends keyof Elements[Tag]
      ? Same<Elements[Tag][Name], Elements[Tag][Camel[Name]]> extends true
        ? never
        : `${Tag}.${Name}`
      : never
  }[Html[Tag][number] & keyof Camel & keyof Elements[Tag]]
}[Exclude<keyof Html, '*'>]

describe('JSX attribute names', () => {
  it('accepts every element and every attribute name of the standards', () => {
    const tags: Complete<MissingTag> = true
    const html: Complete<MissingHtml> = true
    const camel: Complete<MissingCamel> = true
    const global: Complete<MissingGlobal> = true
    const svg: Complete<MissingSvg> = true
    const sameTypes: Complete<DifferentTypes> = true

    expect([tags, html, camel, global, svg, sameTypes]).toEqual([true, true, true, true, true, true])
  })

  it('knows the case of every camelCase name on an SVG element', () => {
    const known: Complete<CaseUnknown> = true
    const typed: Complete<Exclude<LoweredOnSvg, CasedOnSvg>> = true
    expect([known, typed]).toEqual([true, true])

    // The server's table is the standard's: the names that keep their case.
    const kept = SVG_ATTRIBUTES.filter((name) => /[A-Z]/.test(name))
    expect([...SVG_CASED_ATTRS].sort()).toEqual([...kept, ...ONLY_IN_SVG_1].sort())

    // The client's list has every other name, and none of the table.
    const lowered = [...SVG_LOWERED_NAMES, ...LOWERED_WITHOUT_TYPE]
    expect(lowered.filter((name) => !SVG_LOWERED_ATTR_RE.test(name))).toEqual([])
    expect([...SVG_CASED_ATTRS].filter((name) => SVG_LOWERED_ATTR_RE.test(name))).toEqual([])

    // And nothing in that list is there without a name.
    const parts = /\^\((.*)\)$/.exec(SVG_LOWERED_ATTR_RE.source)?.[1]?.split('|') ?? []
    expect(parts.length).toBeGreaterThan(10)
    expect(parts.filter((part) => !lowered.some((name) => new RegExp(`^${part}`).test(name)))).toEqual([])
  })

  it('takes every keyword of the standard, and no other word where the set is closed', () => {
    const names: Complete<ValueWithoutName> = true
    const values: Complete<MissingValue> = true
    const closed: Complete<AcceptsWrongWord> = true

    expect([names, values, closed]).toEqual([true, true, true])
  })

  it('still refuses a misspelt name', () => {
    type Known = 'autocomplete' extends keyof Elements['input'] ? true : false
    type Misspelt = 'autocomplet' extends keyof Elements['input'] ? true : false

    expect([true satisfies Known, false satisfies Misspelt]).toEqual([true, false])
  })
})
