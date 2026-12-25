import { countRegexSteps, superLinearInput } from '../regex-steps'

/** One pattern per piece of syntax the matcher models. */
const PATTERNS = [
  /^a+b?$/,
  /a|bc|^$/,
  /(?:ab|a)(c|bcd)*d/,
  /(?<first>a)b/,
  /a{2}b{1,2}c{2,}/,
  /a+?b*?c??/,
  /(a*)*b/,
  /^(?:a|bc){1,3}$/,
  /^(?!ab)(?=.b)../,
  /\ba.\B/,
  /[^a\]\\-]\x20\u0062/,
  /\d\w\s/,
  /^b$/m,
  /a.b/s,
  /AB/i,
  /^[\p{L}\u{1F600}]+$/u,
]

function words(alphabet: string[], length: number): string[] {
  const shorter = length === 0 ? [] : words(alphabet, length - 1)

  return ['', ...alphabet.flatMap((char) => (length === 0 ? [] : shorter.map((word) => char + word)))]
}

describe('countRegexSteps', () => {
  it('reaches the verdict of the engine on every short string', () => {
    const inputs = words(['a', 'b', 'c', 'd', ' ', '\n', '1', '\u{1F600}'], 4)

    // A disagreement throws, so the results only have to be read.
    for (const re of PATTERNS) {
      const { result, exceeded } = countRegexSteps(() => inputs.map((input) => re.test(input)))

      expect(exceeded).toBeNull()
      expect(result, String(re)).toEqual(inputs.map((input) => re.test(input)))
    }
  })

  it('counts the steps of every regex method and restores the engine afterwards', () => {
    const native = RegExp.prototype.exec
    const trace = countRegexSteps(() => {
      const parts = 'a,b'.split(/,/)

      return `${parts.join('')} ${'a1b2'.replace(/\d/g, '#')} ${'xay'.search(/a/)}`
    })

    expect(trace.result).toBe('ab a#b# 1')
    expect(trace.regexes.map((re) => re.source)).toEqual([',', '\\d', 'a'])
    expect(trace.steps).toBeGreaterThan(0)
    expect(RegExp.prototype.exec).toBe(native)
  })

  it('counts the same steps on every run', () => {
    const run = () => countRegexSteps(() => /^(?:a|ab)+c$/.test('abab'.repeat(8))).steps

    expect(run()).toBe(run())
  })

  it('counts the same with more patterns and characters than it remembers', () => {
    const run = () => countRegexSteps(() => /^a+b$/.test('aaab')).steps
    const steps = run()
    const patterns = Array.from({ length: 300 }, (_, i) => new RegExp(`^a{${i}}$`))
    const { result } = countRegexSteps(() => patterns.filter((re) => re.test('aaaa')).map(String))
    const everyChar = String.fromCodePoint(...Array.from({ length: 1500 }, (_, i) => 0x4e00 + i))

    expect(result).toEqual(['/^a{4}$/'])
    expect(countRegexSteps(() => /^[^a]+$/.test(`${everyChar}${everyChar}`)).result).toBe(true)
    expect(run()).toBe(steps)
  })

  it('stops at the limit and names the pattern', () => {
    const { result, exceeded, steps } = countRegexSteps(() => /^(a+)+$/.test(`${'a'.repeat(64)}b`), 1000)

    expect(result).toBe(false)
    expect(String(exceeded)).toBe('/^(a+)+$/')
    expect(steps).toBeLessThan(1100)
  })

  it('refuses syntax it does not model, and restores the engine', () => {
    const native = RegExp.prototype.exec

    for (const re of [/(?<=a)b/, /(a)\1/, new RegExp('[a--b]', 'v')]) {
      expect(() => countRegexSteps(() => re.test('ab')), String(re)).toThrow(/\[Pyreon\] countRegexSteps does not model/)
    }
    expect(RegExp.prototype.exec).toBe(native)
  })
})

describe('superLinearInput', () => {
  const find = (re: RegExp, ...samples: string[]) => superLinearInput((input) => re.test(input), samples)

  it('finds an input for a pattern with an ambiguous repeat', () => {
    expect(find(/^(a+)+$/, 'aa')).toContain('/^(a+)+$/ on ')
    expect(find(/^(?:\d|[1a])+$/, 'a')).toContain('more than 1000 steps per character')
    expect(find(/^x\s*[\s,]+y$/, 'x,y')).toContain('.repeat(n)')
  })

  it('reports quadratic growth that stays under the step limit', () => {
    expect(superLinearInput((input) => /0+$/.test(input), ['10'], { size: 32 })).toMatch(/steps for n = 32, \d+ for n = 128/)
  })

  it('tells a line break from other whitespace', () => {
    // With the `m` flag, `^` holds after a line break and not after a space.
    expect(find(/^(\s*)([#>+-])/m, '- a')).toContain('"\\n".repeat(n)')
    expect(find(/^([^\S\n\r\u2028\u2029]*)([#>+-])/m, '- a')).toBeNull()
  })

  it('repeats a unit inside a sample, for a function that drops the end of its input', () => {
    const trimmed = (input: string) => input.replace(/[^!-~]+/g, ' ').trim().replace(/^'+|'+$/g, '')

    expect(superLinearInput(trimmed, ["a'b"])).toContain('"\'".repeat(n) + "')
    expect(superLinearInput((input) => input.replace(/[^!-~]+/g, ' ').trim(), ["a'b"])).toBeNull()
  })

  it('refuses to report on no sample', () => {
    expect(() => find(/a/)).toThrow('[Pyreon] superLinearInput needs a sample')
  })

  it('accepts linear patterns', () => {
    // The quantifier pattern of the matcher itself.
    expect(find(/^(?:([*+?])|\{(\d+)(?:(,)(\d*))?\})(\??)/, '{10,20}?', '{1}')).toBeNull()
    expect(find(/^[\s,]+y$/, ', y')).toBeNull()
    expect(find(/^(?:[a-z]{4})*(?:[a-z]{2}==)?$/, 'abcdab==')).toBeNull()
    // `replace` starts every run at 0; `test` with the `g` flag would go on from the last match.
    expect(superLinearInput((input) => input.replace(/[^a-z]/g, ''), ['a1'])).toBeNull()
  })
})
