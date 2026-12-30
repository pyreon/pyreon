/**
 * Pure-function unit tests for the `?font` import plugin's helpers.
 * Server-side; no DOM, no Vite, no sharp. The import itself is tested in real
 * builds and in a dev server: `integration/font-import-build.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import {
  buildFontFace,
  emitFontDescriptorModule,
  fontFormat,
  fontMimeType,
  inferFontMeta,
  parseFontQueryOverrides,
} from '../internal-server'

describe('fontMimeType', () => {
  it.each([
    ['woff2', 'font/woff2'],
    ['woff', 'font/woff'],
    ['ttf', 'font/ttf'],
    ['otf', 'font/otf'],
    ['eot', 'application/vnd.ms-fontobject'],
  ])('maps .%s → %s', (ext, mime) => {
    expect(fontMimeType(ext)).toBe(mime)
    expect(fontMimeType(`.${ext}`)).toBe(mime)
    expect(fontMimeType(ext.toUpperCase())).toBe(mime)
  })

  it('falls back to font/woff2 for unknown extensions', () => {
    expect(fontMimeType('xyz')).toBe('font/woff2')
  })
})

describe('fontFormat', () => {
  it.each([
    ['woff2', 'woff2'],
    ['woff', 'woff'],
    ['ttf', 'truetype'],
    ['otf', 'opentype'],
    ['eot', 'embedded-opentype'],
  ])('maps .%s → format("%s")', (ext, fmt) => {
    expect(fontFormat(ext)).toBe(fmt)
    expect(fontFormat(`.${ext}`)).toBe(fmt)
    expect(fontFormat(ext.toUpperCase())).toBe(fmt)
  })

  it('falls back to woff2 for unknown extensions', () => {
    expect(fontFormat('xyz')).toBe('woff2')
  })
})

describe('inferFontMeta — family / weight / style extraction', () => {
  it('plain filename: family from stem, default weight + style', () => {
    expect(inferFontMeta('display.woff2')).toEqual({
      family: 'display',
      weight: 400,
      style: 'normal',
    })
  })

  it('hyphenated family with no weight token', () => {
    expect(inferFontMeta('display-bold.woff2')).toEqual({
      family: 'display',
      weight: 700, // 'bold' is a known weight keyword
      style: 'normal',
    })
  })

  it('numeric weight suffix → weight', () => {
    expect(inferFontMeta('inter-700.woff2')).toEqual({
      family: 'inter',
      weight: 700,
      style: 'normal',
    })
  })

  it('italic style suffix', () => {
    expect(inferFontMeta('inter-italic.woff2')).toEqual({
      family: 'inter',
      weight: 400,
      style: 'italic',
    })
  })

  it('weight + style combined', () => {
    expect(inferFontMeta('inter-700-italic.woff2')).toEqual({
      family: 'inter',
      weight: 700,
      style: 'italic',
    })
  })

  it('all known weight keywords', () => {
    const cases: Array<[string, number]> = [
      ['x-thin', 100],
      ['x-hairline', 100],
      ['x-extralight', 200],
      ['x-ultralight', 200],
      ['x-light', 300],
      ['x-normal', 400],
      ['x-regular', 400],
      ['x-medium', 500],
      ['x-semibold', 600],
      ['x-demibold', 600],
      ['x-bold', 700],
      ['x-extrabold', 800],
      ['x-ultrabold', 800],
      ['x-black', 900],
      ['x-heavy', 900],
    ]
    for (const [name, expected] of cases) {
      expect(inferFontMeta(`${name}.woff2`).weight).toBe(expected)
    }
  })

  it('underscore separators also tokenize', () => {
    expect(inferFontMeta('inter_700_italic.woff2')).toEqual({
      family: 'inter',
      weight: 700,
      style: 'italic',
    })
  })

  it('non-CSS-spec numeric weights (e.g. 5) are NOT treated as weights', () => {
    // CSS spec weights are 100-900 in multiples of 100, but the
    // inferred-from-filename heuristic accepts any 3-digit numeric
    // between 100-900. `inter-5.woff2` keeps `5` as part of family.
    expect(inferFontMeta('inter-5.woff2')).toEqual({
      family: 'inter-5',
      weight: 400,
      style: 'normal',
    })
  })

  it('oblique style', () => {
    expect(inferFontMeta('serif-oblique.woff2')).toEqual({
      family: 'serif',
      weight: 400,
      style: 'oblique',
    })
  })

  it('strips full path before parsing', () => {
    expect(inferFontMeta('/abs/path/to/inter-700.woff2')).toEqual({
      family: 'inter',
      weight: 700,
      style: 'normal',
    })
  })
})

describe('parseFontQueryOverrides', () => {
  it('parses family override', () => {
    expect(parseFontQueryOverrides('family=Inter')).toEqual({ family: 'Inter' })
  })

  it('parses weight override', () => {
    expect(parseFontQueryOverrides('weight=700')).toEqual({ weight: 700 })
  })

  it('parses style override', () => {
    expect(parseFontQueryOverrides('style=italic')).toEqual({ style: 'italic' })
  })

  it('parses all three combined', () => {
    expect(parseFontQueryOverrides('family=Inter&weight=700&style=italic')).toEqual({
      family: 'Inter',
      weight: 700,
      style: 'italic',
    })
  })

  it('returns empty object for empty query', () => {
    expect(parseFontQueryOverrides('')).toEqual({})
  })

  it('ignores unrecognized keys', () => {
    expect(parseFontQueryOverrides('foo=bar')).toEqual({})
  })

  it('weight=garbage → ignored (caller falls back to filename inference)', () => {
    expect(parseFontQueryOverrides('weight=abc')).toEqual({})
  })

  it('style=garbage → ignored', () => {
    expect(parseFontQueryOverrides('style=bogus')).toEqual({})
  })

  it('strips leading ? and font marker (matches what plugin passes)', () => {
    // The plugin passes the query AFTER `?` and `font` is implicit in
    // the import. So `font&family=X&weight=700` is what reaches us.
    // The implementation uses URLSearchParams which silently ignores
    // any bare key without a value.
    expect(parseFontQueryOverrides('font&family=X&weight=700')).toEqual({
      family: 'X',
      weight: 700,
    })
  })
})

const INTER = { family: 'inter', weight: 700, style: 'normal', display: 'swap', type: 'font/woff2', format: 'woff2' } as const

describe('buildFontFace', () => {
  it('builds a complete @font-face rule', () => {
    expect(buildFontFace('/assets/inter-abc123.woff2', INTER)).toBe(`@font-face {
  font-family: 'inter';
  src: url("/assets/inter-abc123.woff2") format('woff2');
  font-weight: 700;
  font-style: normal;
  font-display: swap;
}`)
  })

  it('keeps a family name with a quote or a backslash inside its string', () => {
    expect(buildFontFace('/x.woff2', { ...INTER, family: "It's \\ here" })).toContain("font-family: 'It\\'s \\\\ here';")
  })
})

describe('emitFontDescriptorModule', () => {
  /** Runs the module with the address that Vite would give for its `?url` import. */
  const descriptorOf = (code: string, src: string) =>
    new Function('src', code.replace(/^import .*$/gm, '').replace('export default', 'return'))(src) as Record<string, unknown>

  it('exports a frozen descriptor that reads as its family name', () => {
    const font = descriptorOf(emitFontDescriptorModule('/app/src/inter-700.woff2', false, INTER), '/assets/inter-abc.woff2')
    const { format: _format, ...described } = INTER

    expect({ ...font }).toEqual({ ...described, src: '/assets/inter-abc.woff2', fontFace: buildFontFace('/assets/inter-abc.woff2', INTER) })
    expect(`${font} ${String(font)}`).toBe('inter inter')
    expect(Object.isFrozen(font)).toBe(true)
  })

  it('imports the stylesheet and the address, and tells Vite to write a file of the app', () => {
    const imports = (isPublic: boolean) =>
      [...emitFontDescriptorModule('/fonts/a "b".woff2', isPublic, INTER).matchAll(/^import (?:src from )?(".*")$/gm)].map(([, id]) => JSON.parse(id!))
    const stylesheet = '/fonts/a "b".woff2?font-face&family=inter&weight=700&style=normal&display=swap&lang.css'

    expect(imports(false)).toEqual([stylesheet, '/fonts/a "b".woff2?url&no-inline'])
    expect(imports(true)).toEqual([stylesheet, '/fonts/a "b".woff2?url'])
  })
})

describe('parseFontQueryOverrides — display', () => {
  it('parses a valid display override', () => {
    expect(parseFontQueryOverrides('display=optional')).toEqual({ display: 'optional' })
    expect(parseFontQueryOverrides('display=block')).toEqual({ display: 'block' })
  })

  it('ignores invalid display values (falls back to the swap default downstream)', () => {
    expect(parseFontQueryOverrides('display=bogus')).toEqual({})
  })

  it('composes with family/weight/style', () => {
    expect(parseFontQueryOverrides('family=Hero&weight=700&display=fallback')).toEqual({
      family: 'Hero',
      weight: 700,
      display: 'fallback',
    })
  })
})
