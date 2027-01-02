// Which page a router opens, asked of the web router, of the emitted Swift and of the emitted Kotlin.
//
// A guard that compiles proves nothing about whom it lets in, so the same app source runs three times: on the web
// router, and through PMTC against the SHIPPED native routers (`PyreonRouter.swift` / `PyreonRouter.kt`). Only the view
// layer is a stand-in: a view is the text it shows. Every app of a table is compiled in ONE program per target, each in
// its own namespace, so a table of any length costs one `swiftc` and one `kotlinc`.
//
// An answer is the text of the page a path opens, `-` when a guard keeps the app from it, and `none` when no route has
// the path. A guard that refuses by redirecting or by staying where the app was is a `-` as well.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'

export type Target = 'swift' | 'kotlin'

/** One app, the states it is asked in (statements that set its module signals) and the paths it is asked for. */
export interface AnswerCase {
  /** The text of a module whose `App` renders a router. */
  readonly source: string
  readonly states: readonly string[]
  readonly paths: readonly string[]
}

/** The answers of one app: a row for each state, a word for each path. */
export type Answers = readonly string[]

const REPO = join(import.meta.dirname, '../../../../..')
const ROUTERS = join(REPO, 'packages/native')

/** The app with one function per state, so the same assignments run on every target. */
const withStates = ({ source, states }: AnswerCase): string =>
  `${source}\n${states.map((state, i) => `export function pyreonState${i}() { ${state} }`).join('\n')}\n`

// ── Web ─────────────────────────────────────────────────────────────────────

interface WebRouter {
  push(path: string): Promise<void>
  destroy(): void
  currentRoute(): { path: string; params: Record<string, string>; matched: readonly { component?: unknown }[] }
}

type WebModule = Record<string, unknown>

interface WebRouterModule extends WebModule {
  readonly RouterView: unknown
  createRouter(config: { routes: unknown }): WebRouter
  resolveRoute(path: string, routes: unknown): { matched: readonly unknown[] }
}

const webRouter = (): Promise<WebRouterModule> => import(join(REPO, 'packages/core/router/src/index.ts')) as Promise<WebRouterModule>

const webModules: Record<string, () => Promise<WebModule>> = {
  '@pyreon/reactivity': () => import(join(REPO, 'packages/core/reactivity/src/index.ts')) as Promise<WebModule>,
  '@pyreon/store': () => import(join(REPO, 'packages/fundamentals/store/src/index.ts')) as Promise<WebModule>,
  '@pyreon/primitives': async () => ({ Text: 'Text' }),
}

interface WebNode {
  readonly type: unknown
  readonly props: Record<string, unknown>
  readonly children: readonly unknown[]
}

/** The text a web page shows, with `outlet` where its `<RouterView />` stands. */
function webText(node: unknown, RouterView: unknown, outlet: () => string): string {
  if (Array.isArray(node)) return node.map((n) => webText(n, RouterView, outlet)).join('')
  if (node === null || typeof node !== 'object') return String(node ?? '')
  const { type, props, children } = node as WebNode
  if (type === RouterView) return outlet()

  return typeof type === 'function' ? webText(type(props), RouterView, outlet) : webText(children, RouterView, outlet)
}

export async function webAnswers(app: AnswerCase): Promise<Answers> {
  const js = ts.transpileModule(withStates(app), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'pyreonNode', jsxFragmentFactory: 'pyreonFragment' },
  }).outputText
  const { RouterView, createRouter, resolveRoute, ...rest } = await webRouter()
  let routes: unknown
  const modules: Record<string, WebModule> = {
    '@pyreon/router': { ...rest, RouterView, createRouter: (config: { routes: unknown }) => createRouter({ ...config, routes: (routes = config.routes) }) },
  }
  for (const [name, load] of Object.entries(webModules)) modules[name] = await load()
  const own: Record<string, () => unknown> = {}
  const node = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): WebNode => ({ type, props: props ?? {}, children })
  new Function('exports', 'require', 'pyreonNode', 'pyreonFragment', js)(own, (name: string) => modules[name], node, 'Fragment')

  const rows: string[] = []
  for (const [i] of app.states.entries()) {
    const row: string[] = []
    for (const path of app.paths) {
      own[`pyreonState${i}`]!()
      const router = (own.App!() as WebNode).props.router as WebRouter
      await router.push('/')
      const start = router.currentRoute().path
      await router.push(path)
      const { matched, path: at, params } = router.currentRoute()
      const page = (depth: number): string =>
        matched[depth] === undefined ? '' : webText({ type: matched[depth].component ?? (() => ({ type: RouterView })), props: { params }, children: [] }, RouterView, () => page(depth + 1))
      row.push(path !== start && at === start ? '-' : matched.length === 0 ? (resolveRoute(path, routes).matched.length > 0 ? '-' : 'none') : page(0))
      router.destroy()
    }
    rows.push(row.join(' '))
  }

  return rows
}

// ── Native ──────────────────────────────────────────────────────────────────

/** What a dispatch shows instead of a page. */
const nativeAnswer = (shown: string): string =>
  shown.startsWith('Pyreon Router: access denied') ? '-' : shown.startsWith('Pyreon Router: no route') ? 'none' : shown

function emit(app: AnswerCase, target: Target, index: number): string {
  const { code, warnings } = transform(withStates(app), { target, filename: `Case${index}.tsx` })
  if (warnings.length > 0) throw new Error(`case ${index} compiles with warnings for ${target}:\n${warnings.join('\n')}`)

  return code
}

const run = (command: string, args: readonly string[]): string => {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
  } catch (e) {
    throw new Error(`${command} failed:\n${String((e as { stderr?: unknown }).stderr ?? e)}`)
  }
}

/** Split what a program printed (a line for each app, state and path, in that order) back into the table. */
function table(apps: readonly AnswerCase[], out: string): Answers[] {
  const lines = out.trimEnd().split('\n')

  return apps.map(({ states, paths }) => states.map(() => lines.splice(0, paths.length).map(nativeAnswer).join(' ')))
}

function inFolder<T>(work: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-route-answers-'))
  try {
    return work(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** A view is the text it shows; a stack keeps the function that renders what is pushed on it. */
const SWIFT_VIEWS = `import Foundation
import Observation
public protocol View { associatedtype Body: View; @ViewBuilder var body: Body { get } }
public struct Shown: View { let text: String; public var body: Shown { self } }
func shown<V: View>(_ view: V) -> Shown { (view as? Shown) ?? shown(view.body) }
@resultBuilder public enum ViewBuilder {
  public static func buildExpression<V: View>(_ view: V) -> Shown { shown(view) }
  public static func buildBlock(_ parts: Shown...) -> Shown { Shown(text: parts.map(\\.text).joined()) }
  public static func buildOptional(_ part: Shown?) -> Shown { part ?? Shown(text: "") }
  public static func buildEither(first: Shown) -> Shown { first }
  public static func buildEither(second: Shown) -> Shown { second }
}
func Text(_ text: String) -> Shown { Shown(text: text) }
func Text(verbatim text: String) -> Shown { Shown(text: text) }
func EmptyView() -> Shown { Shown(text: "") }
func RouterView() -> Shown { Shown(text: "") }
func Group(@ViewBuilder _ content: () -> Shown) -> Shown { content() }
enum Alignment { case topLeading }
// The router file names these; no app here uses them.
public typealias AnyView = Shown
public protocol EnvironmentKey { associatedtype Value; static var defaultValue: Value { get } }
public struct EnvironmentValues { public subscript<K: EnvironmentKey>(key: K.Type) -> K.Value { get { K.defaultValue } set {} } }
public struct Binding<Value> { public init(get: @escaping () -> Value, set: @escaping (Value) -> Void) {} }
enum Screen {
  static var router: PyreonRouter! = nil
  static var pushed: ((String) -> Shown)! = nil
}
extension View {
  func frame(minWidth: Double, maxWidth: Double, minHeight: Double, maxHeight: Double, alignment: Alignment) -> Self { self }
  func navigationBarBackButtonHidden(_ hidden: Bool) -> Self { self }
  func navigationDestination(for type: String.Type, @ViewBuilder _ page: @escaping (String) -> Shown) -> Self { Screen.pushed = page; return self }
}
func RouterProvider(router: PyreonRouter, @ViewBuilder _ content: () -> Shown) -> Shown { Screen.router = router; return content() }
@propertyWrapper struct State<Value> { var wrappedValue: Value }
func answer(_ app: () -> Shown, _ path: String) {
  let home = app()
  let router = Screen.router!
  let page = Screen.pushed!
  router.push(path)
  print(router.path.last.map { page($0).text } ?? (path == "/" ? home.text : "Pyreon Router: access denied"))
}
`

export function swiftAnswers(apps: readonly AnswerCase[]): Answers[] {
  // One namespace per app. A function in it is static, and so visible to the views beside it.
  const spaces = apps.map((app, i) => `@available(macOS 14.0, *)\nenum Case${i} {\n${emit(app, 'swift', i).replace(/^(private )?func /gm, '$1static func ')}\n}`)
  const asks = apps.flatMap(({ states, paths }, i) =>
    states.flatMap((_, s) => paths.map((path) => `Case${i}.pyreonState${s}(); answer({ shown(Case${i}.App()) }, ${JSON.stringify(path)})`)),
  )

  return inFolder((dir) => {
    const file = (name: string, text: string): string => {
      writeFileSync(join(dir, name), text)

      return join(dir, name)
    }
    const shipped = ['PyreonRouter.swift', 'PyreonDeepLink.swift'].map((name) =>
      file(name, readFileSync(join(ROUTERS, 'router-swift/Sources/PyreonRouter', name), 'utf8').replace(/^import SwiftUI$/m, 'import Foundation\nimport Observation')),
    )
    // `@PyreonNullable`, on a field of an app's type that may be `null`.
    const json = join(ROUTERS, 'runtime-swift/Sources/PyreonRuntime/PyreonJSON.swift')
    const files = [...shipped, json, file('Views.swift', SWIFT_VIEWS), file('Cases.swift', `import Foundation\nimport Observation\n${spaces.join('\n\n')}`), file('main.swift', asks.join('\n'))]
    const host = process.platform === 'darwin' ? ['-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos14.0`] : []
    run('swiftc', [...host, '-swift-version', '5', '-Onone', '-suppress-warnings', '-o', join(dir, 'run'), ...files])

    return table(apps, run(join(dir, 'run'), []))
  })
}

const COMPOSE = `package androidx.compose.runtime
import kotlin.reflect.KProperty
@Target(AnnotationTarget.FUNCTION, AnnotationTarget.TYPE, AnnotationTarget.PROPERTY_GETTER) annotation class Composable
interface MutableState<T> { var value: T; operator fun component1(): T; operator fun component2(): (T) -> Unit }
private class Held<T>(override var value: T) : MutableState<T> { override fun component1(): T = value; override fun component2(): (T) -> Unit = { value = it } }
fun <T> mutableStateOf(value: T): MutableState<T> = Held(value)
class ProvidableCompositionLocal<T>(val current: T)
fun <T> compositionLocalOf(make: () -> T): ProvidableCompositionLocal<T> = ProvidableCompositionLocal(make())
operator fun <T> MutableState<T>.getValue(owner: Any?, property: KProperty<*>): T = value
operator fun <T> MutableState<T>.setValue(owner: Any?, property: KProperty<*>, next: T) { value = next }
fun <T> remember(make: () -> T): T = make()
`

/** The deep-link file names it; no app here is opened by a link. */
const ANDROID_URI = `package android.net
interface Uri { val scheme: String?; val host: String?; val path: String?; val encodedQuery: String? }
`

const KOTLIN_VIEWS = `package answers
import androidx.compose.runtime.Composable
import com.pyreon.router.PyreonRouter
annotation class Serializable
annotation class SerialName(val value: String)
annotation class EncodeDefault
val shown = StringBuilder()
lateinit var router: PyreonRouter
lateinit var screen: @Composable () -> Unit
fun Text(text: String) { shown.append(text) }
fun RouterView() {}
fun Column(content: @Composable () -> Unit) = content()
fun RouterProvider(given: PyreonRouter, content: @Composable () -> Unit) { router = given; screen = content }
fun answer(app: () -> Unit, path: String) {
  app()
  router.push(path)
  shown.clear()
  screen()
  println(if (router.path.value.isEmpty() && path != "/") "Pyreon Router: access denied" else shown.toString())
}
`

export function kotlinAnswers(apps: readonly AnswerCase[]): Answers[] {
  const java = jvmPath()
  if (java === undefined) throw new Error('no JVM to run the Kotlin apps (install a JDK or set JAVA_HOME)')
  const imports = 'import androidx.compose.runtime.*\nimport com.pyreon.router.*\nimport answers.*'
  const asks = apps.map(
    ({ states, paths }, i) =>
      `fun ask${i}() {\n${states.flatMap((_, s) => paths.map((path) => `  case${i}.pyreonState${s}(); answer({ case${i}.App() }, ${JSON.stringify(path)})`)).join('\n')}\n}`,
  )

  return inFolder((dir) => {
    const file = (name: string, text: string): string => {
      writeFileSync(join(dir, name), text)

      return join(dir, name)
    }
    const files = [
      ...['PyreonRouter.kt', 'PyreonDeepLink.kt'].map((name) => join(ROUTERS, 'router-kotlin/src/main/kotlin/com/pyreon/router', name)),
      file('Compose.kt', COMPOSE),
      file('Uri.kt', ANDROID_URI),
      file('Views.kt', KOTLIN_VIEWS),
      ...apps.map((app, i) => file(`Case${i}.kt`, `package case${i}\n${imports}\n${emit(app, 'kotlin', i)}`)),
      file('Main.kt', `package answers\n${asks.join('\n')}\nfun main() {\n${apps.map((_, i) => `  ask${i}()`).join('\n')}\n}\n`),
    ]
    run('kotlinc', ['-nowarn', ...files, '-include-runtime', '-d', join(dir, 'run.jar')])

    return table(apps, run(java, ['-cp', join(dir, 'run.jar'), 'answers.MainKt']))
  })
}

/** Where the toolchains are required (CI), a missing one fails its rows instead of skipping them. */
const isRequired = process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1'

export const canAnswerInSwift = (): boolean => isRequired || isSwiftcAvailable()
export const canAnswerInKotlin = (): boolean => isRequired || (isKotlincAvailable() && jvmPath() !== undefined)
