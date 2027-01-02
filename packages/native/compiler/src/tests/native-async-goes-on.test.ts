// What a page has started goes on when the page leaves, as on the web: an async handler, a mutation, an async `onMount`.
// What belongs to the page itself (its state, the callbacks of one `mutate(…)` call, a refetch) ends with it.
//
// The stories are the ones the web runs in `goes-on.test.ts` of @pyreon/query. iOS runs them in the real SwiftUI, where a
// Mac has it. Android runs the shipped runtime with the coroutine library that kotlinc comes with. A few lines stand in
// for Compose there: they keep what a composition remembers, and let go of it when the page leaves.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PAGES, STORIES, type Step, type Story } from '../../../../fundamentals/query/src/tests/native-goes-on-corpus'
import { isKotlincAvailable, isSwiftUIAvailable, isSwiftcAvailable } from '../validate'
import { canRunKotlinLite, canRunSwift, jvmPath, kotlincLib } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

type Target = 'swift' | 'kotlin'

/** A handler that fails is reported, with its page or without it. Only the native runtimes say so on the console. */
const FAILED = '[Pyreon] Unhandled error in an async handler'

const NATIVE_STORIES: Readonly<Record<string, Story>> = {
  ...STORIES,
  'a handler fails on its page': { page: 'Handler', steps: ['press', 'fail'], says: [FAILED] },
  'a handler fails after its page has left': { page: 'Handler', steps: ['press', 'leave', 'fail'], says: [FAILED] },
}

const emit = (target: Target, source = PAGES) => transform(source, { target, filename: 'App.tsx' })
const REPO = join(import.meta.dirname, '../../../../..')
const shipped = (path: string): string => readFileSync(join(REPO, 'packages', path), 'utf8')

function program(files: Readonly<Record<string, string>>, build: (dir: string, paths: string[]) => string): string {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-goes-on-'))
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)

    return build(dir, Object.keys(files).map((name) => join(dir, name)))
  } catch (e) {
    throw new Error(String((e as { stderr?: unknown }).stderr ?? e), { cause: e })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The main program: each story on a new page, and how many mutations are left at the end. */
const play = (steps: Readonly<Record<Step, string>>, show: (page: string) => string, turn: string): string =>
  Object.entries(NATIVE_STORIES)
    .map(([name, story]) => [`say("== ${name}"); release(); ${show(story.page)}; ${turn}`, ...story.steps.map((step) => `${steps[step]}; ${turn}`), `${steps.leave}; ${turn}`].join('\n  '))
    .join('\n  ')

/** Without the function `say`, on one line or on several: the program has its own. */
const withoutSay = (code: string, keyword: string): string => code.replace(new RegExp(`^${keyword} say\\(.*(?:\\}$|\\{\\n[\\s\\S]*?\\n {0,2}\\}$)`, 'm'), '')

/** Counts the mutations that are alive. */
const counted = (source: string, [made, count]: readonly [string, string]): string => {
  expect(source).toContain(made)

  return source.replace(made, count)
}

const SWIFT_FILES = [
  ...['PyreonNumber', 'PyreonCollections', 'PyreonDate', 'PyreonJSON', 'PyreonSlice', 'PyreonIntl', 'PyreonHttp', 'PyreonUser', 'PyreonPage'].map((f) => `native/runtime-swift/Sources/PyreonRuntime/${f}.swift`),
  'fundamentals/hooks/native/swift/PyreonAuth.swift',
  'fundamentals/query/native/swift/PyreonQuery.swift',
  'fundamentals/query/native/swift/PyreonMutation.swift',
]

const SWIFT_MAIN = `import AppKit
import SwiftUI
func say(_ text: String) { print(text) }
/// Every request of the app waits here until a story answers it.
final class Wire: URLProtocol {
  private static let lock = NSLock()
  nonisolated(unsafe) private static var waiting: [Wire] = []
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() { Self.lock.withLock { Self.waiting.append(self) } }
  override func stopLoading() {}
  static func answer(_ status: Int) {
    let end = Date().addingTimeInterval(5)
    while Date() < end, lock.withLock({ waiting.isEmpty }) { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
    let all = lock.withLock { let all = waiting; waiting = []; return all }
    if all.isEmpty { print("no request was sent") }
    for one in all {
      one.client?.urlProtocol(one, didReceive: HTTPURLResponse(url: one.request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
      one.client?.urlProtocolDidFinishLoading(one)
    }
  }
}
@Observable final class Shown { var page = "" }
/// The pages over the one that is shown.
nonisolated(unsafe) var above: [String] = []
struct Stage: View {
  let shown: Shown
  var body: some View {
    VStack { switch shown.page {
${[...new Set(Object.values(NATIVE_STORIES).map((story) => story.page))].map((page) => `      case "${page}": ${page}()`).join('\n')}
      default: EmptyView()
    } }.pyreonPage(in: { above })
  }
}
MainActor.assumeIsolated {
  setvbuf(stdout, nil, _IOLBF, 0)
  URLProtocol.registerClass(Wire.self)
  NSApplication.shared.setActivationPolicy(.prohibited)
  let shown = Shown()
  let window = NSWindow(contentRect: NSRect(x: -4000, y: -4000, width: 400, height: 400), styleMask: [.borderless], backing: .buffered, defer: false)
  window.contentView = NSHostingView(rootView: Stage(shown: shown))
  window.orderBack(nil)
  func turn() {
    let end = Date().addingTimeInterval(0.12)
    while Date() < end { window.contentView?.layoutSubtreeIfNeeded(); RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
  }
  ${play(
    { press: 'press()', leave: 'shown.page = ""', cover: 'above = ["/next"]', answer: 'Wire.answer(200)', fail: 'Wire.answer(500)', 'sign out': 'PyreonAuth<Int>().signOut()', clear: 'PyreonQueryCache.shared.clear()' },
    (page) => `above = []; shown.page = "${page}"`,
    'turn()',
  )}
  say("== at the end"); say("\\(mutations) mutations, \\(PyreonUser.runningCount) running")
}
`

function runSwift(): string {
  const sources = Object.fromEntries(SWIFT_FILES.map((path) => [path.slice(path.lastIndexOf('/') + 1), shipped(path).replace(/^import PyreonRuntime$/m, '')]))
  sources['PyreonMutation.swift'] = counted(sources['PyreonMutation.swift']!, [
    '        self.perUser = perUser\n    }\n\n    /// Back to idle.',
    '        self.perUser = perUser\n        mutations += 1\n    }\n    deinit { mutations -= 1 }\n\n    /// Back to idle.',
  ])
  const files = {
    ...sources,
    'Pages.swift': `import Foundation\nimport SwiftUI\nnonisolated(unsafe) var mutations = 0\n${withoutSay(emit('swift').code.replace(/^import .*$/gm, ''), 'func')}`,
    'main.swift': SWIFT_MAIN,
  }

  return program(files, (dir, paths) => {
    const host = ['-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos14.0`]
    execFileSync('swiftc', [...host, '-swift-version', '5', '-Onone', '-suppress-warnings', '-o', join(dir, 'run'), ...paths], { stdio: 'pipe' })

    return execFileSync(join(dir, 'run'), [], { encoding: 'utf8', timeout: 90_000 })
  })
}

/** Compose, as far as these pages need it: what a composition remembers, its effects, and the jobs of its page. */
const COMPOSE = `package androidx.compose.runtime
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.reflect.KProperty
import kotlinx.coroutines.*
@Target(AnnotationTarget.FUNCTION, AnnotationTarget.TYPE) annotation class Composable
interface RememberObserver { fun onRemembered(); fun onForgotten(); fun onAbandoned() }
interface State<out T> { val value: T }
interface MutableState<T> : State<T> { override var value: T }
private class Held<T>(override var value: T) : MutableState<T>
fun <T> mutableStateOf(value: T): MutableState<T> = Held(value)
operator fun <T> State<T>.getValue(owner: Any?, property: KProperty<*>): T = value
operator fun <T> MutableState<T>.setValue(owner: Any?, property: KProperty<*>, next: T) { value = next }
class DisposableEffectScope { fun onDispose(run: () -> Unit): () -> Unit = run }
/** The main thread, which the coroutine library finds as it finds Android's. */
object StageThread : MainCoroutineDispatcher() {
  override val immediate get() = this
  override fun dispatch(context: kotlin.coroutines.CoroutineContext, block: Runnable) { Stage.queue.add(block) }
}
@OptIn(InternalCoroutinesApi::class) class StageThreadFactory : kotlinx.coroutines.internal.MainDispatcherFactory {
  override val loadPriority get() = 0
  override fun createDispatcher(allFactories: List<kotlinx.coroutines.internal.MainDispatcherFactory>) = StageThread
}
private class Slot(var keys: List<Any?>, var value: Any?, var leave: () -> Unit = {})
object Stage {
  val queue = LinkedBlockingQueue<Runnable>()
  /** As in Compose, the job of a page is a child of the one that draws it: an error nobody catches there ends both. */
  private val drawing = CoroutineScope(Dispatchers.Main + Job())
  private var slots = mutableListOf<Slot>()
  private var at = 0
  private val due = mutableListOf<() -> Unit>()
  private var page: () -> Unit = {}
  private fun slot(vararg keys: Any?, make: () -> Any?): Slot {
    if (at == slots.size) slots.add(Slot(keys.toList(), make()).also { new -> (new.value as? RememberObserver)?.let { due.add(it::onRemembered) } })
    val slot = slots[at++]
    if (slot.keys != keys.toList()) { slot.keys = keys.toList(); slot.value = make() }
    return slot
  }
  @Suppress("UNCHECKED_CAST") fun <T> remembered(vararg keys: Any?, make: () -> T): T = slot(*keys, make = make).value as T
  fun effect(vararg keys: Any?, run: DisposableEffectScope.() -> (() -> Unit)) {
    var changed = false
    val slot = slot(*keys) { changed = true; null }
    if (changed) due.add { slot.leave(); slot.leave = DisposableEffectScope().run() }
  }
  fun scope(): CoroutineScope {
    val slot = slot { CoroutineScope(Dispatchers.Main + Job(drawing.coroutineContext[Job])) }
    val scope = slot.value as CoroutineScope
    slot.leave = { scope.cancel() }
    return scope
  }
  fun show(page: () -> Unit) { this.page = page; draw() }
  fun draw() { at = 0; page(); val all = due.toList(); due.clear(); for (run in all) run() }
  fun leave() {
    for (slot in slots.reversed()) { (slot.value as? RememberObserver)?.onForgotten(); slot.leave() }
    slots = mutableListOf(); page = {}
  }
  /** What waits for the main thread runs, until it has been quiet for a while. */
  fun turn() { while (true) (queue.poll(120, TimeUnit.MILLISECONDS) ?: break).run() }
}
fun <T> remember(make: () -> T): T = Stage.remembered(make = make)
fun <T> remember(key: Any?, make: () -> T): T = Stage.remembered(key, make = make)
fun rememberCoroutineScope(): CoroutineScope = Stage.scope()
fun DisposableEffect(vararg keys: Any?, run: DisposableEffectScope.() -> (() -> Unit)) = Stage.effect(*keys, run = run)
fun LaunchedEffect(key: Any?, run: suspend CoroutineScope.() -> Unit) { val scope = Stage.scope(); Stage.effect(key) { scope.launch(block = run); { } } }
`

const KOTLIN_MAIN = `
/** Every request of the app waits here until a story answers it. */
object PyreonHttpOkHttp : PyreonHttpExecutor {
  private val waiting = mutableListOf<java.util.concurrent.CompletableFuture<Int>>()
  override fun send(request: PyreonHttpRequest): PyreonHttpResponse {
    val answer = java.util.concurrent.CompletableFuture<Int>()
    synchronized(waiting) { waiting.add(answer) }
    return PyreonHttpResponse(answer.get())
  }
  fun answer(status: Int) {
    val end = System.nanoTime() + 5_000_000_000
    while (System.nanoTime() < end && synchronized(waiting) { waiting.isEmpty() }) Thread.sleep(5)
    val all = synchronized(waiting) { waiting.toList().also { waiting.clear() } }
    if (all.isEmpty()) println("no request was sent")
    for (one in all) one.complete(status)
  }
}
fun say(text: String) = println(text)
val mutations = mutableListOf<java.lang.ref.WeakReference<Any>>()
fun left(): Int {
  repeat(50) { System.gc(); if (mutations.all { it.get() == null }) return 0; Thread.sleep(10) }
  return mutations.count { it.get() != null }
}
fun main() {
  System.setErr(System.out)
  ${play(
    { press: 'press(); Stage.draw()', leave: 'Stage.leave()', cover: 'Stage.leave()', answer: 'PyreonHttpOkHttp.answer(200)', fail: 'PyreonHttpOkHttp.answer(500)', 'sign out': 'PyreonAuth<Int>().signOut()', clear: 'PyreonQueryCache.clear()' },
    (page) => `Stage.show { ${page}() }`,
    'Stage.turn()',
  )}
  say("== at the end"); say("\${left()} mutations, \${PyreonUser.runningCount} running")
  kotlin.system.exitProcess(0)
}
`

const KOTLIN_FILES = [
  ...['PyreonNumber', 'PyreonSlice', 'PyreonHttp', 'PyreonUser', 'PyreonPromise'].map((f) => `native/runtime-kotlin/src/main/kotlin/com/pyreon/runtime/${f}.kt`),
  'fundamentals/hooks/native/kotlin/com/pyreon/runtime/PyreonAuth.kt',
  'fundamentals/query/native/kotlin/com/pyreon/runtime/PyreonQuery.kt',
  'fundamentals/query/native/kotlin/com/pyreon/runtime/PyreonMutation.kt',
]

function runKotlin(): string {
  const lib = kotlincLib()!
  const coroutines = join(lib, 'kotlinx-coroutines-core-jvm.jar')
  const sources = Object.fromEntries(KOTLIN_FILES.map((path) => [path.slice(path.lastIndexOf('/') + 1), shipped(path)]))
  sources['PyreonMutation.kt'] = counted(sources['PyreonMutation.kt']!, ['    internal var pageHasLeft = false\n', '    init { mutations.add(java.lang.ref.WeakReference(this)) }\n    internal var pageHasLeft = false\n'])
  const pages = withoutSay(emit('kotlin').code.replace(/^(?:(?:import|package) .*|@Serializable)$/gm, ''), 'fun')
  const files = {
    ...sources,
    'Compose.kt': COMPOSE,
    'Main.kt': `package com.pyreon.runtime\nimport androidx.compose.runtime.*\nimport kotlinx.coroutines.*\nfun Text(text: String) {}\n${pages}\n${KOTLIN_MAIN}`,
  }

  return program(files, (dir, paths) => {
    execFileSync('kotlinc', ['-nowarn', '-cp', coroutines, ...paths, '-include-runtime', '-d', join(dir, 'run.jar')], { stdio: 'pipe' })

    mkdirSync(join(dir, 'META-INF/services'), { recursive: true })
    writeFileSync(join(dir, 'META-INF/services/kotlinx.coroutines.internal.MainDispatcherFactory'), 'androidx.compose.runtime.StageThreadFactory')

    return execFileSync(jvmPath()!, ['-cp', `${dir}:${join(dir, 'run.jar')}:${coroutines}`, 'com.pyreon.runtime.MainKt'], { encoding: 'utf8', timeout: 90_000 })
  })
}

/** What each story said. */
const told = (output: string): Record<string, string[]> =>
  Object.fromEntries(
    output
      .split(/^== /m)
      .slice(1)
      .map((part) => part.trimEnd().split('\n'))
      .map(([name, ...lines]) => [name!, lines.map((line) => (line.startsWith(FAILED) ? FAILED : line))]),
  )

const EXPECTED = {
  ...Object.fromEntries(Object.entries(NATIVE_STORIES).map(([name, { says, native }]) => [name, native ?? says])),
  // Every page has left and every call has settled: nothing is held any more.
  'at the end': ['0 mutations, 0 running'],
}

describe('what a page has started goes on without it', () => {
  it('nothing about the pages is a warning', () => {
    expect([emit('swift').warnings, emit('kotlin').warnings]).toEqual([[], []])
  })

  it('an async handler, a mutation and a call of an endpoint start on the scope that goes on', () => {
    const { code } = emit('kotlin', `${PAGES}export function Fires() { return <Text onPress={() => put({})}>x</Text> }`)
    expect(code).not.toContain('rememberCoroutineScope()')
    expect(code).toMatch(/save\.begin\(\)\.let \{ __mine -> pyreonAsyncScope\.launch \{/)
    expect(code).toMatch(/fun send\(\) \{\n {4}pyreonAsyncScope\.launch \{/)
    expect(code).toMatch(/LaunchedEffect\(Unit\) \{\n {4}pyreonAsyncScope\.launch \{\n {6}try \{/)
  })

  it('every page of a router knows whether another one covers it', () => {
    const app = (tabs: string, view: string): string => `import { createRouter, RouterProvider, RouterView, routerTabs } from '@pyreon/router'
import { Tab, Tabs, Text } from '@pyreon/primitives'
function Home() { return <Text>home</Text> }
function Item() { return <Text>item</Text> }
export function App() {
  const router = createRouter({ routes: [{ path: '/', component: Home }, { path: '/item', component: Item }]${tabs} })
  return <RouterProvider router={router}>${view}</RouterProvider>
}`
    const marks = (source: string): string[] => emit('swift', source).code.match(/\.pyreonPage\(.*?\}\)/g) ?? []
    expect(marks(app('', '<RouterView />'))).toEqual(['.pyreonPage(in: { router.path })', '.pyreonPage(__pyreonPath, in: { router.path })'])
    expect(marks(app('', '<><Text>bar</Text><RouterView /></>'))).toHaveLength(2)
    const tab = (name: string, label: string): string => `<Tab value="${name}" label="${label}"><RouterView /></Tab>`
    expect(
      marks(app(", tabs: routerTabs([{ name: 'home', root: '/' }, { name: 'item', root: '/item' }])", `<Tabs router={router}>${tab('home', 'Home')}${tab('item', 'Item')}</Tabs>`)),
    ).toEqual(['home', 'item'].flatMap((name) => [`.pyreonPage(in: { router.tabPath("${name}") })`, `.pyreonPage(__pyreonPath, in: { router.tabPath("${name}") })`]))
  })

  it('the refetch of a query stays with the page', () => {
    const { code, warnings } = emit(
      'kotlin',
      `import { useQuery } from '@pyreon/query'
import { Button, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
export function App() {
  const n = signal(0)
  const q = useQuery<string>(() => ({ queryKey: ['a'], queryFn: () => fetch('https://api.example.com/a').then((r) => r.json()) }))
  const wait = async () => { n.set(1) }
  return <Button onPress={() => { q.refetch(); wait() }}>{q.data() ?? ''}</Button>
}`,
    )
    expect(warnings).toEqual([])
    expect(code).toContain('  val pyreonPageScope = rememberCoroutineScope()')
    expect(code).toContain('launch = { __refetch -> pyreonPageScope.launch { __refetch() } }')
    expect(code).toContain('    pyreonAsyncScope.launch {')
    // The scope is declared before what reads it.
    expect(code.indexOf('val pyreonPageScope')).toBeLessThan(code.indexOf('LaunchedEffect('))
  })

  it('`perUser` is read where it is written, and named where it is not', () => {
    const source = (option: string): string => `import { createHttp } from '@pyreon/http'
import { useMutation } from '@pyreon/query'
import { Button } from '@pyreon/primitives'
const api = createHttp({ baseUrl: 'https://api.example.com' })
const put = api.endpoint('PUT /note')
export function App(props: { mine: boolean }) {
  const save = useMutation(${option})
  return <Button onPress={() => save.mutate({})}>x</Button>
}`
    const made = (target: Target, option: string): string => /PyreonMutation<\w+>\([^)]*\)/.exec(emit(target, source(option)).code)![0]
    for (const [option, swift, kotlin] of [
      ['put.mutation()', 'PyreonMutation<Void>()', 'PyreonMutation<Unit>()'],
      ['{ ...put.mutation(), perUser: true }', 'PyreonMutation<Void>()', 'PyreonMutation<Unit>()'],
      ['{ ...put.mutation(), perUser: false }', 'PyreonMutation<Void>(perUser: false)', 'PyreonMutation<Unit>(perUser = false)'],
      ['put.mutation({ perUser: false })', 'PyreonMutation<Void>(perUser: false)', 'PyreonMutation<Unit>(perUser = false)'],
    ] as const) {
      expect([made('swift', option), made('kotlin', option)], option).toEqual([swift, kotlin])
      expect(emit('swift', source(option)).warnings, option).toEqual([])
    }
    const unread = emit('swift', source('{ ...put.mutation(), perUser: props.mine }'))
    expect(unread.code).toContain('PyreonMutation<Void>()')
    expect(unread.warnings.join('\n')).toContain('`perUser` must be `true` or `false`')
  })

  it.runIf(isSwiftcAvailable())('the pages build for iOS', () => {
    expect(validateSwiftWithStubs(emit('swift').code).error ?? '').toBe('')
  })

  it.runIf(isKotlincAvailable())('the pages build for Android', () => {
    expect(validateKotlin(emit('kotlin').code).error ?? '').toBe('')
  })

  it.runIf(canRunSwift() && isSwiftUIAvailable())('in SwiftUI', () => expect(told(runSwift())).toEqual(EXPECTED), 240_000)

  it.runIf(canRunKotlinLite())('with the coroutines of Android', () => expect(told(runKotlin())).toEqual(EXPECTED), 240_000)
})
