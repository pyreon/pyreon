// The key of a query that sends a body holds a digest of it — in `@pyreon/http` on the web, `pyreonDigest` in the
// native runtimes. Asserted by EXECUTION over the examples that the web's own test reads (`body-key-vectors.json`):
// the shipped runtime file is compiled by the real toolchain and run.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bodyDigest } from '../../../../fundamentals/http/src/body-key'
import vectors from '../../../../fundamentals/http/src/tests/body-key-vectors.json'
import { resolveJava } from '../../../runtime-kotlin/scripts/java-runtime'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SWIFT_SRC = join(__dirname, '../../../runtime-swift/Sources/PyreonRuntime/PyreonDigest.swift')
const KOTLIN_SRC = join(__dirname, '../../../runtime-kotlin/src/main/kotlin/com/pyreon/runtime/PyreonDigest.kt')

const texts = vectors.texts.map((v) => v.text)
const digests = vectors.texts.map((v) => v.digest)

/** A string literal in Swift source, every non-ASCII scalar escaped. */
const swiftLit = (s: string): string =>
  `"${[...s].map((ch) => (/[ !#-[\]-~]/.test(ch) ? ch : `\\u{${(ch.codePointAt(0) as number).toString(16)}}`)).join('')}"`

/** A string literal in Kotlin source: UTF-16 units escaped, `$` too. */
const kotlinLit = (s: string): string =>
  `"${Array.from({ length: s.length }, (_, i) => (/[ !#%-[\]-~]/.test(s[i] as string) ? s[i] : `\\u${s.charCodeAt(i).toString(16).padStart(4, '0')}`)).join('')}"`

function run(lines: (dir: string) => string): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-body-key-'))
  try {
    return lines(dir).trimEnd().split('\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('pyreonDigest answers as the web does', () => {
  it.skipIf(!isSwiftcAvailable())('Swift', () => {
    const got = run((dir) => {
      writeFileSync(join(dir, 'main.swift'), texts.map((t) => `print(pyreonDigest(${swiftLit(t)}))`).join('\n'))
      execFileSync('swiftc', [SWIFT_SRC, join(dir, 'main.swift'), '-o', join(dir, 'run')], { stdio: 'pipe' })

      return execFileSync(join(dir, 'run'), { encoding: 'utf8' })
    })
    expect(got).toEqual(digests)
  }, 240_000)

  it.skipIf(!isKotlincAvailable() || resolveJava() === undefined)('Kotlin', () => {
    const got = run((dir) => {
      const calls = texts.map((t) => `    println(pyreonDigest(${kotlinLit(t)}))`).join('\n')
      writeFileSync(join(dir, 'Main.kt'), `import com.pyreon.runtime.pyreonDigest\n\nfun main() {\n${calls}\n}\n`)
      execFileSync('kotlinc', [KOTLIN_SRC, join(dir, 'Main.kt'), '-include-runtime', '-d', join(dir, 'run.jar')], { stdio: 'pipe' })

      return execFileSync(resolveJava() as string, ['-jar', join(dir, 'run.jar')], { encoding: 'utf8' })
    })
    expect(got).toEqual(digests)
  }, 240_000)
})

const source = (args: string): string => `
import { Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
import { useQuery } from '@pyreon/query'
import { createHttp } from '@pyreon/http'
interface Found { id: string }
const api = createHttp({ baseUrl: '/api' })
const search = api.endpoint('POST /search')
export function Page(props: { page: number }) {
  const text = signal('a')
  const found = useQuery<Found>(() => search.query(${args}))
  return <Text>{found.data()?.id ?? ''}</Text>
}
`

describe.each(['swift', 'kotlin'] as const)('the key of a native query (%s)', (target) => {
  const emit = (args: string) => transform(source(args), { target })
  const digestCall = (text: string) =>
    target === 'swift' ? `:\\(pyreonDigest("${text}"))"` : `:\${pyreonDigest("${text}")}"`
  const slot = (value: string) =>
    target === 'swift' ? `\\(PyreonJSON.stringify(${value}))` : `\${PyreonJson.stringify(${value})}`

  it('without a body it is the method and the URL', () => {
    expect(emit('').code).toContain('"POST:/api/search"')
  })

  it.each([
    ["{ json: { q: 'a', page: 1 } }", bodyDigest({ json: { q: 'a', page: 1 } })],
    ["{ form: { q: 'a b', p: 1 } }", bodyDigest({ form: { q: 'a b', p: 1 } })],
    ["{ body: 'plain' }", bodyDigest({ body: 'plain' })],
  ])('%s: the digest of the web', (args, digest) => {
    const r = emit(args)
    expect(r.warnings).toEqual([])
    expect(r.code).toContain(`"POST:/api/search:${digest}"`)
  })

  it('a body that changes is a part of the key that starts the request again', () => {
    const r = emit('{ json: { q: text(), page: props.page } }')
    expect(r.warnings).toEqual([])
    const json = `json:{\\"page\\":${slot('page')},\\"q\\":${slot('text')}}`
    const start = target === 'swift' ? '.task(id: ' : 'LaunchedEffect('
    expect(r.code).toContain(`${start}"POST:/api/search${digestCall(json)})`)
    expect(r.code).toContain(`setKey("POST:/api/search${digestCall(json)})`)
  })

  it('a form is digested in the order that the web sorts it into', () => {
    expect(emit("{ form: { b: text(), a: 'x' } }").code).toContain(
      target === 'swift'
        ? 'pyreonDigest("form:\\(PyreonURL.query("", "a", "x", "b", text))")'
        : 'pyreonDigest("form:${PyreonURL.query("", "a", "x", "b", text)}")',
    )
  })

  it('a body that cannot be compared is named', () => {
    expect(emit('{ body: text() }').warnings).toEqual([expect.stringContaining('is not in the key of a native query')])
  })

  it.skipIf(target === 'swift' ? !isSwiftcAvailable() : !isKotlincAvailable())('compiles', () => {
    const { code } = emit("{ query: { page: props.page }, json: { q: text(), tags: ['a', 'b'] } }")
    const result = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
    expect(result.ok, JSON.stringify(result)).toBe(true)
  }, 240_000)
})
