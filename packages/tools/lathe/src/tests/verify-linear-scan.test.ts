/**
 * The verifier reads text it does not control: the emitted Swift / Kotlin
 * (megabytes, with spec-controlled identifiers and comments) and the output
 * directory. A backtracking regular expression over such text is a ReDoS
 * (CodeQL `js/polynomial-redos` flagged `outputDir.replace(/\/+$/, '')`), so
 * these readers are linear scans. Each reads a hostile text at two sizes, 10x
 * apart, and its steps are COUNTED: a linear scan takes about 10x as many, a
 * quadratic one about 100x. No clock, so a busy machine changes nothing.
 */
import { countRegexSteps } from '@pyreon/test-utils/regex-steps'
import { trimTrailingSlashes, undecodableFields } from '../verify/lower'

type Method = (this: unknown, ...args: unknown[]) => unknown

/** Methods that look at one place of a text, or give back a part of it without reading it. */
const AT_ONE_PLACE = new Set<PropertyKey>(['at', 'charAt', 'charCodeAt', 'codePointAt', 'endsWith', 'slice', 'startsWith', 'substring'])
const TRIMS = new Set<PropertyKey>(['trim', 'trimEnd', 'trimStart'])

/** The characters one call of a string method reads: all of them, unless it is known to stop earlier. */
function charactersRead(name: PropertyKey, text: string, args: unknown[], result: unknown): number {
  // `countRegexSteps` counts what a regular expression reads.
  if (AT_ONE_PLACE.has(name) || args[0] instanceof RegExp) return 1
  if (TRIMS.has(name)) return 1 + text.length - (result as string).length
  if (name !== 'indexOf') return text.length
  const end = result === -1 ? text.length : (result as number) + (args[0] as string).length

  return end - ((args[1] as number | undefined) ?? 0)
}

/**
 * The characters `read` takes from `text`: by string methods and `for…of` (also
 * from parts of it), and by index from `text` itself. An index read on a part of
 * the text cannot be counted, so the loop in `annotationEnd` reads with `charAt`.
 */
function textSteps(read: (text: string) => unknown, text: string): number {
  let steps = 0
  const proto = String.prototype as unknown as Record<PropertyKey, Method>
  // The symbols too: `for…of` calls `[Symbol.iterator]`.
  const methods = Reflect.ownKeys(proto)
    .filter((name) => name !== 'constructor' && typeof proto[name] === 'function')
    .map((name) => [name, proto[name] as Method] as const)
  // A plain string does not tell that `text[i]` was read; an object in its place does.
  const watched = new Proxy(Object(text) as object, {
    get(target, key) {
      const member: unknown = Reflect.get(target, key)
      if (typeof key === 'string' && Number.isInteger(Number(key))) steps++

      return typeof member === 'function' ? member.bind(text) : member
    },
  })
  for (const [name, method] of methods) {
    proto[name] = function (...args) {
      const result = method.apply(this, args)
      steps += charactersRead(name, this as string, args, result)

      return result
    }
  }
  try {
    read(watched as unknown as string)
  } finally {
    for (const [name, method] of methods) proto[name] = method
  }

  return steps
}

/** Every step `read` takes on `text`: the characters it reads and the steps of its regular expressions. */
function stepsOf(read: (text: string) => unknown, text: string): number {
  const regex = countRegexSteps(() => read(text))
  expect(regex.exceeded, 'a regular expression took more than 5,000,000 steps: it reads the text again and again').toBeNull()

  return textSteps(read, text) + regex.steps
}

/** How many times more steps `read` takes on `make(10 * n)` than on `make(n)`. */
function growth(read: (text: string) => unknown, make: (n: number) => string, n = 200): { times: number; message: string } {
  const small = stepsOf(read, make(n))
  const large = stepsOf(read, make(10 * n))
  const times = large / small

  return { times, message: `10x the text took ${times.toFixed(1)}x the steps (${small}, then ${large}): it is read again and again, not once` }
}

function expectLinear(read: (text: string) => unknown, make: (n: number) => string): void {
  const { times, message } = growth(read, make)
  expect(times, message).toBeLessThan(15)
}

describe('the verifier reads hostile text in linear time', () => {
  it('a run of `/` in the output directory (the CodeQL finding)', () => {
    expect(trimTrailingSlashes('/a/b///')).toBe('/a/b')
    expect(trimTrailingSlashes('a')).toBe('a')
    expect(trimTrailingSlashes('///')).toBe('')
    expectLinear(trimTrailingSlashes, (n) => `${'/'.repeat(n)}x`)
    expectLinear(trimTrailingSlashes, (n) => '/'.repeat(n))
  })

  it.each<[string, (n: number) => string, 'swift' | 'kotlin']>([
    ['a Swift declaration line of spaces with no `{`', (n) => `struct A: ${' '.repeat(n)}Codable`, 'swift'],
    ['a Swift field whose type is a run of spaces', (n) => `struct A: Codable {\n  var a: ${' '.repeat(n)}x\n}`, 'swift'],
    ['a Swift field of `:` and `=`', (n) => `struct A: Codable {\n  var a: ${':='.repeat(n)}\n}`, 'swift'],
    ['a Kotlin parameter whose type is a run of spaces', (n) => `@Serializable\ndata class A(val a: ${' '.repeat(n)}x)`, 'kotlin'],
    ['a run of annotations', (n) => `@Serializable\ndata class A(${'@B '.repeat(n)}val a: Any)`, 'kotlin'],
    ['many `@Serializable` markers', (n) => '@Serializable'.repeat(n), 'kotlin'],
    ['many Swift declarations', (n) => 'struct A: Codable {\n  var a: Any\n}\n'.repeat(n), 'swift'],
    ['many Kotlin declarations', (n) => '@Serializable\ndata class A(val a: Any)\n'.repeat(n), 'kotlin'],
    ['a run of `/`', (n) => '/'.repeat(n), 'swift'],
  ])('%s', (_name, make, target) => {
    expectLinear((text) => undecodableFields(text, target), make)
  })

  it.each<[string, (text: string) => unknown]>([
    ['by index', (text) => {
      for (let from = 0; from < text.length; from++) {
        let at = from
        while (text[at] === '/') at++
      }
    }],
    ['by a string method', (text) => {
      for (let from = 0; from < text.length; from++) text.slice(from).includes('x')
    }],
    ['by `charAt` on a part of it', (text) => {
      for (let from = 0; from < text.length; from++) {
        const part = text.slice(from)
        for (let at = 0; at < part.length; at++) part.charAt(at)
      }
    }],
    ['by `for…of` on a part of it', (text) => {
      for (let from = 0; from < text.length; from++) {
        let slashes = 0
        for (const c of text.slice(from)) if (c === '/') slashes++
      }
    }],
    ['by a regular expression', (text) => text.replace(/\/+$/, '')],
  ])('the count sees a text that is read again and again %s', (_name, read) => {
    expect(growth(read, (n) => `${'/'.repeat(n)}-`, 100).times).toBeGreaterThan(50)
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

  it.each<[string, string, 'swift' | 'kotlin']>([
    ['Kotlin', '@Serializable\ndata class A(\n@Serializable\ndata class B(val x: Any)', 'kotlin'],
    ['Kotlin, in a comment', '/* @Serializable data class A( */\n@Serializable\ndata class B(val x: Any)', 'kotlin'],
    ['Swift', 'struct A: Codable {\nstruct B: Codable {\n  var x: Any\n}', 'swift'],
    ['Swift, in a comment', '/*\nstruct A: Codable {\n*/\nstruct B: Codable {\n  var x: Any\n}', 'swift'],
  ])('a declaration after one that never closes is still read (%s)', (_name, code, target) => {
    expect(undecodableFields(code, target)).toEqual([expect.stringMatching(/declaration `B`: field `x` is `Any`/)])
  })
})
