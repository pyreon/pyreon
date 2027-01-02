/**
 * A generated `<Op>Data` component shows the same moments on iOS and Android as on the web.
 *
 * What the component hands to `children` is taken out of the emitted Swift and Kotlin and run with the query runtime
 * that ships, over the table the web test reads too (`helpers/query-moments.ts`). Requests wait until a step answers
 * them, so an answer to an older key can arrive late.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveConfig } from '../core/config'
import { generate } from '../core/generate'
import { canRunPlainKotlin, hasSwiftc, kotlinRun, type RunResult, swiftRun } from './helpers/native-toolchain'
import { MOMENTS } from './helpers/query-moments'
import { transform } from './native-plugins'

/** A file of the query runtime as it ships. */
const runtime = (path: string): string => readFileSync(join(__dirname, '../../../../fundamentals/query/native', path), 'utf8')

const SPEC = {
  openapi: '3.1.0',
  info: { title: 'S', version: '1' },
  servers: [{ url: 'https://s.test' }],
  paths: {
    '/pets/{id}': {
      get: {
        operationId: 'getPet',
        tags: ['pets'],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'x', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } },
        },
      },
    },
  },
  components: { schemas: { Pet: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } } },
}

/** The arguments between the bracket at `open` and the one that closes it. */
function argumentsAt(code: string, open: number): string[] {
  const out: string[] = []
  let depth = 0
  let from = open + 1
  for (let i = open; i < code.length; i++) {
    const c = code[i] as string
    if ('([{'.includes(c)) depth++
    if (')]}'.includes(c)) depth--
    if (depth === 0 || (depth === 1 && c === ',')) {
      out.push(code.slice(from, i).trim())
      from = i + 1
    }
    if (depth === 0) return out
  }
  throw new Error('the call of `children` does not end')
}

/** What the component of `target` hands to `children`, and the name of its query. */
function handedOver(target: 'swift' | 'kotlin'): { query: string; data: string; error: string; refetch: string } {
  const out = generate(JSON.stringify(SPEC), resolveConfig({ input: 'x', target: 'multiplatform' }))
  const file = out.files.find((f) => f.path === 'pets.native.tsx')?.contents as string
  const { code } = transform(file, { target })
  const calls = [...code.matchAll(/\bchildren(?=\()/g)]
  expect(calls, `one call of \`children\`:\n${code}`).toHaveLength(1)
  const args = argumentsAt(code, (calls[0]?.index ?? 0) + 'children'.length)
  expect(args, `three arguments:\n${code}`).toHaveLength(3)
  const [data, error, refetch] = args as [string, string, string]

  return { query: (/^\w+/.exec(data) as RegExpExecArray)[0], data, error, refetch }
}

/** The table's steps with the text each one waits for, in the program's language. */
const steps = (row: (step: string, shows: string) => string): string =>
  MOMENTS.map((m) => row(JSON.stringify(m.step), JSON.stringify(m.shows))).join('\n')

function swiftProgram(): string {
  const { query, data, error, refetch } = handedOver('swift')

  return `import Foundation

enum Failed: Error { case request }

final class Requests: @unchecked Sendable {
    private let lock = NSLock()
    private var waiting: [CheckedContinuation<String, Error>] = []
    var count: Int { lock.lock(); defer { lock.unlock() }; return waiting.count }
    func next() async throws -> String {
        try await withCheckedThrowingContinuation { c in lock.lock(); waiting.append(c); lock.unlock() }
    }
    func answer(back: Int, _ result: Result<String, Error>) {
        lock.lock(); let c = waiting[waiting.count - 1 - back]; lock.unlock()
        c.resume(with: result)
    }
}

@available(macOS 14.0, *)
@MainActor
func program() async {
    let ${query} = PyreonQuery<String>(queryKey: "")
    let requests = Requests()
    func shown() -> String {
        let data: String? = ${data}
        let error: Error? = ${error}
        return data ?? (error != nil ? "error" : "loading")
    }
    func again() {
        let refetch: () -> Void = ${refetch}
        refetch()
    }
    func open(_ key: String) {
        ${query}.setKey(key)
        _Concurrency.Task { @MainActor in await ${query}.run { try await requests.next() } }
    }
    func pause() async { try? await _Concurrency.Task.sleep(nanoseconds: 2_000_000) }
    func step(_ name: String, _ shows: String) async {
        var asked = requests.count
        switch name {
        case "open": open("a"); asked += 1
        case "other key": open("b"); asked += 1
        case "refetch": again(); asked += 1
        case "fail": requests.answer(back: 0, .failure(Failed.request))
        case "answer one": requests.answer(back: 0, .success("one"))
        case "answer two": requests.answer(back: 0, .success("two"))
        case "late answer": requests.answer(back: 1, .success("late"))
        default: fatalError(name)
        }
        for _ in 0..<1000 where requests.count < asked || shown() != shows { await pause() }
        for _ in 0..<10 { await pause() } // time for an answer that must change nothing
        print(shown())
    }
${steps((step, shows) => `    await step(${step}, ${shows})`)}
}
if #available(macOS 14.0, *) { await program() }
`
}

/** Compose's state as plain classes: all the query runtime needs of it. */
const COMPOSE = `package androidx.compose.runtime

interface MutableState<T> { var value: T }
fun <T> mutableStateOf(initial: T): MutableState<T> = object : MutableState<T> { override var value: T = initial }
interface RememberObserver { fun onRemembered(); fun onForgotten(); fun onAbandoned() }
`

function kotlinProgram(): string {
  const { query, data, error, refetch } = handedOver('kotlin')

  return `package app

import com.pyreon.runtime.PyreonQuery
import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.coroutines.startCoroutine
import kotlin.coroutines.suspendCoroutine

/** Runs on the calling thread until the block waits; an answer goes on from there. */
private fun start(block: suspend () -> Unit) {
    block.startCoroutine(Continuation(EmptyCoroutineContext) { it.getOrThrow() })
}

fun main() {
    val ${query} = PyreonQuery<String>("")
    val requests = ArrayList<Continuation<String>>()
    fun shown(): String {
        val data: String? = ${data}
        val error: Throwable? = ${error}
        return data ?: if (error != null) "error" else "loading"
    }
    fun again() {
        val refetch: () -> Unit = ${refetch}
        refetch()
    }
    fun open(key: String) {
        ${query}.setKey(key)
        start { ${query}.run({ start(it) }) { suspendCoroutine { requests.add(it) } } }
    }
    fun step(name: String) {
        when (name) {
            "open" -> open("a")
            "other key" -> open("b")
            "refetch" -> again()
            "fail" -> requests.last().resumeWithException(Exception("the request failed"))
            "answer one" -> requests.last().resume("one")
            "answer two" -> requests.last().resume("two")
            "late answer" -> requests[requests.size - 2].resume("late")
            else -> error(name)
        }
        println(shown())
    }
${steps((step) => `    step(${step})`)}
}
`
}

/** `step → shows`, so a difference says where it is. */
function read(result: RunResult): string[] {
  expect(result.ok, result.output).toBe(true)
  const shown = result.output.trim().split('\n')

  return MOMENTS.map((m, i) => `${m.step} → ${shown[i] ?? 'nothing'}`)
}

const EXPECTED = MOMENTS.map((m) => `${m.step} → ${m.shows}`)

describe('the moments of a generated data component', () => {
  it.each(['swift', 'kotlin'] as const)('%s hands over the data, the error and `refetch`', (target) => {
    const { query, data, error, refetch } = handedOver(target)
    expect(data).toContain(query)
    expect(error).toContain('error')
    expect(refetch).toContain('refetch')
  })

  it('are the ones of the web in Swift', { skip: !hasSwiftc() || process.platform !== 'darwin', timeout: 180_000 }, () => {
    const result = swiftRun({ 'PyreonQuery.swift': runtime('swift/PyreonQuery.swift'), 'main.swift': swiftProgram() })
    expect(read(result)).toEqual(EXPECTED)
  })

  it('are the ones of the web in Kotlin', { skip: !canRunPlainKotlin(), timeout: 180_000 }, () => {
    const files = {
      'Compose.kt': COMPOSE,
      'PyreonQuery.kt': runtime('kotlin/com/pyreon/runtime/PyreonQuery.kt'),
      'Main.kt': kotlinProgram(),
    }
    expect(read(kotlinRun(files, 'app.MainKt'))).toEqual(EXPECTED)
  })
})
