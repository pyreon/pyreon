/**
 * The verifier reads text it does not control: the emitted Swift / Kotlin
 * (megabytes, with spec-controlled identifiers and comments) and the output
 * directory. A backtracking regular expression over such text is a ReDoS
 * (CodeQL `js/polynomial-redos` flagged `outputDir.replace(/\/+$/, '')`), so
 * these readers are linear scans. Each is timed on a hostile input at two
 * sizes, 10x apart: a linear scan grows about 10x, a quadratic one about 100x.
 * The bound (30x) is relative to the smaller run in the same test, not a
 * wall-clock number, so a loaded machine slows both alike.
 */
import { trimTrailingSlashes, undecodableFields } from '../verify/lower'

/** The fastest of three runs, in ms. */
function time(run: () => unknown): number {
  let best = Number.POSITIVE_INFINITY
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    run()
    best = Math.min(best, performance.now() - start)
  }

  return best
}

/** How much slower `make(10 * n)` runs than `make(n)` (at least 1 ms each, so timer noise cannot dominate). */
function growth(make: (n: number) => () => unknown, n = 20_000): number {
  make(n)() // warm up
  const small = Math.max(time(make(n)), 1)
  const large = Math.max(time(make(n * 10)), 1)

  return large / small
}

describe('the verifier reads hostile text in linear time', () => {
  it('a run of `/` in the output directory (the CodeQL finding)', () => {
    expect(trimTrailingSlashes('/a/b///')).toBe('/a/b')
    expect(trimTrailingSlashes('a')).toBe('a')
    expect(trimTrailingSlashes('///')).toBe('')
    expect(growth((n) => () => trimTrailingSlashes(`${'/'.repeat(n)}x`))).toBeLessThan(30)
    expect(growth((n) => () => trimTrailingSlashes('/'.repeat(n)))).toBeLessThan(30)
  })

  it.each<[string, (n: number) => string, 'swift' | 'kotlin']>([
    ['a Swift declaration line of spaces with no `{`', (n) => `struct A: ${' '.repeat(n)}Codable`, 'swift'],
    ['a Swift field whose type is a run of spaces', (n) => `struct A: Codable {\n  var a: ${' '.repeat(n)}x\n}`, 'swift'],
    ['a Swift field of `:` and `=`', (n) => `struct A: Codable {\n  var a: ${':='.repeat(n)}\n}`, 'swift'],
    ['a Kotlin parameter whose type is a run of spaces', (n) => `@Serializable\ndata class A(val a: ${' '.repeat(n)}x)`, 'kotlin'],
    ['a run of annotations', (n) => `@Serializable\ndata class A(${'@B '.repeat(n)}val a: Any)`, 'kotlin'],
    ['many `@Serializable` markers', (n) => '@Serializable'.repeat(n), 'kotlin'],
    ['a run of `/`', (n) => '/'.repeat(n), 'swift'],
  ])('%s', (_name, text, target) => {
    expect(growth((n) => () => undecodableFields(text(n), target))).toBeLessThan(30)
  })

  it('the detector still finds what it found', () => {
    expect(undecodableFields('struct T: Codable {\n  var f: Any\n  var ok: String = "a=b"\n}', 'swift')).toEqual([
      expect.stringMatching(/^lathe: declaration `T`: field `f` is `Any`/),
    ])
    expect(
      undecodableFields('@Serializable\ndata class T(@SerialName("x") val f: Map<String, Any>, @Contextual val c: Any, var g: Any? = null)', 'kotlin'),
    ).toEqual([
      expect.stringMatching(/declaration `T`: field `f` is `Map<String, Any>`/),
      expect.stringMatching(/declaration `T`: field `g` is `Any\?`/),
    ])
    expect(undecodableFields('@Serializable(with = X::class)\ndata class T(val f: Any)', 'kotlin')).toEqual([])
  })
})
