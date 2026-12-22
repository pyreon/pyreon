/**
 * The shared table for the attribute guard (`../url-guard-cases`), checked
 * against the platform instead of against the guard: the renderers' tests ask
 * whether the guard agrees with the table, this one whether the table is right.
 */
import { URL_ATTRS } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import {
  HANDLER_NAME_CASES,
  IMAGE_VALUE_CASES,
  LINK_URL_PARTS,
  URL_SITES,
  URL_VALUE_CASES,
  type UrlValueCase,
} from '../url-guard-cases'

/** `null`, `undefined` and booleans say whether there is an attribute; every other value has a text. */
const hasText = ({ make }: UrlValueCase): boolean => {
  const { value } = make()

  return value != null && typeof value !== 'boolean'
}

/** What the URL parser makes of a value written into an attribute of a page. */
const parse = (value: unknown): URL => new URL(String(value), 'https://page.test/')

/** The schemes that carry their own document or script instead of an address. */
const isRefusedScheme = (url: URL): boolean => ['javascript:', 'vbscript:', 'data:'].includes(url.protocol)

/** An image without a script in it, read from a `data:` URL as the browser reads it. */
const isPlainImage = (url: URL): boolean => {
  const comma = url.pathname.indexOf(',')
  const type = url.pathname.slice(0, comma)
  const body = url.pathname.slice(comma + 1)

  return type.startsWith('image/') && !(/;\s*base64$/.test(type) ? atob(body) : body).includes('<script')
}

describe('the attribute guard table', () => {
  it.each([
    ['URL_VALUE_CASES', URL_VALUE_CASES.map((c) => c.name)],
    ['IMAGE_VALUE_CASES', IMAGE_VALUE_CASES.map((c) => c.name)],
    ['URL_SITES', URL_SITES.map((s) => `${s.svg ? 'svg ' : ''}${s.tag} ${s.prop}`)],
    ['HANDLER_NAME_CASES', HANDLER_NAME_CASES.map((c) => c.name)],
    ['LINK_URL_PARTS', [...LINK_URL_PARTS]],
  ])('%s has entries, each of them once', (_, names) => {
    expect(names.length).toBeGreaterThan(0)
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([])
  })

  it('has both answers in every group, so a guard that always says the same fails', () => {
    for (const cases of [URL_VALUE_CASES, IMAGE_VALUE_CASES]) {
      expect(cases.some((c) => c.written === null && hasText(c))).toBe(true)
      expect(cases.some((c) => c.written !== null && hasText(c))).toBe(true)
    }
    expect(new Set(HANDLER_NAME_CASES.map((c) => c.written))).toEqual(new Set([true, false]))
  })

  it.each(URL_VALUE_CASES.filter(hasText))('$name: refused exactly when the URL parser finds such a scheme', ({ make, written }) => {
    const text = String(make().value)

    expect(written).toBe(isRefusedScheme(parse(text)) ? null : text)
  })

  it.each(IMAGE_VALUE_CASES)('on an image, $name: a data URL is written when it is a plain image', ({ make, written }) => {
    const text = String(make().value)
    const url = parse(text)

    expect(written).toBe(isRefusedScheme(url) && !(url.protocol === 'data:' && isPlainImage(url)) ? null : text)
  })

  it('a case with a counter starts at zero for each use and counts every conversion', () => {
    const counted = URL_VALUE_CASES.filter((c) => c.make().conversions)
    expect(counted.length).toBeGreaterThan(0)
    for (const { name, make } of counted) {
      const { value, conversions } = make()
      const before = conversions?.()
      void [String(value), String(value)]

      expect([name, before, conversions?.()]).toEqual([name, 0, 2])
    }
  })

  it('has a site for every URL attribute the guard knows', () => {
    // `poster` is an image's: it stands with IMAGE_VALUE_CASES, not with these.
    expect(new Set([...URL_SITES.map((s) => s.attr), 'poster'])).toEqual(URL_ATTRS)
    for (const { prop, attr } of URL_SITES) expect(prop.toLowerCase()).toBe(attr)
  })

  it('lists every part of a URL, next to the URL itself and its read-only origin', () => {
    const url = parse('/')
    const parts = []
    for (const name in url) if (typeof url[name as keyof URL] === 'string') parts.push(name)

    expect(new Set(['href', 'origin', ...LINK_URL_PARTS])).toEqual(new Set(parts))
  })

  it.each(HANDLER_NAME_CASES)('$name is data exactly when an element has no handler of that name', ({ name, written }) => {
    expect(name.toLowerCase() in document.createElement('img')).toBe(!written)
  })
})
