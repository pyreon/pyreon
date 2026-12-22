/**
 * Every sanitizer takes time linear in the length of the value, and a colour
 * keeps its exact spelling whatever its length.
 */
import { superLinearInput } from '@pyreon/test-utils/regex-steps'
import * as sanitizers from '../sanitize'

/** Values that reach every pattern of the sanitizer. */
const SAMPLES: Record<Exclude<keyof typeof sanitizers, 'longestBacktickRun'>, string[]> = {
  sanitizeColor: ['#ffaa00', 'red', 'rgba( 1, 2.5, 3, 50%)', 'hsl(1 2% 3%)'],
  sanitizeCss: ['&#59; url (', 'expression (', 'javascript :'],
  sanitizeStyle: ['color: red; &#x3b;'],
  sanitizeXmlColor: ['#ffaa00'],
  sanitizeHref: ['https://a.b/c', 'java&#115;cript:a', '\t/a'],
  sanitizeImageSrc: ['data: image/png', 'https://a.b'],
  sanitizeCodeLanguage: ['c++ {1}'],
  markdownLinkDestination: ['a b(c)<d>\\'],
  breakCodeFences: ['a ``` b ````'],
  escapeXml: ['a & <b> "c"'],
}

// Counting the steps of a value with many patterns takes about a second of CPU time.
describe('the sanitizers take linear time', { timeout: 60_000 }, () => {
  it('covers every sanitizer', () => {
    // `longestBacktickRun` is a single character loop without a pattern.
    expect([...Object.keys(SAMPLES), 'longestBacktickRun'].sort()).toEqual(Object.keys(sanitizers).sort())
  })

  it.each(Object.entries(SAMPLES))('%s', (name, samples) => {
    const sanitize = new Map<string, unknown>(Object.entries(sanitizers)).get(name) as (value: string) => string

    expect(superLinearInput(sanitize, samples)).toBeNull()
  })
})

describe('sanitizeColor', () => {
  it('keeps every colour function it accepts, whatever its spacing and precision', () => {
    for (const color of [
      'rgb(1,2,3)',
      'rgb( 1 , 2 , 3 )',
      'rgb(\n  1,\n  2,\n  3\n)',
      'hsla(359.99999999999994, 33.333333333333336%, 66.66666666666667%, 0.30000000000000004)',
    ]) {
      expect(sanitizers.sanitizeColor(color)).toBe(color)
    }
  })

  it('refuses a function without a closing parenthesis or with other characters', () => {
    for (const color of ['rgb(', 'rgb()', 'rgb(1,2,3', 'rgb(1,2,3) x', 'rgb(1;2)']) expect(sanitizers.sanitizeColor(color), color).toBe('')
  })
})
