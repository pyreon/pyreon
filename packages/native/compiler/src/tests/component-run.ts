// Runs what a component of the app shows, without a device: the texts of its first render, then the texts after each of
// its buttons was pressed once, in order. The same source runs as JavaScript and through PMTC with the real swiftc and
// kotlinc, each over a stand-in for the UI framework that keeps the texts and the buttons a render makes.
//
// It covers `Text`, `Stack`, `Button`, `For`, signals, computeds, constants, functions, props, module state and models. A
// component keeps its state between renders by the order it declares it in, as Compose does; effects do not run.
import ts from 'typescript'
import { runKotlinProgram, runSwiftProgram } from './differential-harness'
import { transform } from './first-party-plugins'

const SWIFT_UI = `
import Observation
protocol PyreonModelProtocol: AnyObject {}
enum Screen {
  nonisolated(unsafe) static var texts: [String] = []
  nonisolated(unsafe) static var presses: [() -> Void] = []
  nonisolated(unsafe) static var kept: [AnyObject] = []
  nonisolated(unsafe) static var at = 0
  static func keep<Box: AnyObject>(_ make: () -> Box) -> Box {
    if at == kept.count { kept.append(make()) }
    at += 1
    return kept[at - 1] as! Box
  }
  static func show<V: View>(_ view: () -> V) -> String { texts = []; presses = []; at = 0; view().render(); return texts.joined(separator: "|") }
  static func run<V: View>(_ view: () -> V) {
    kept = []
    print(show(view))
    for index in presses.indices { _ = show(view); presses[index](); print(show(view)) }
  }
}
protocol View { associatedtype Body: View; @ViewBuilder var body: Body { get }; func render() }
extension View { func render() { body.render() } }
extension Never: View { var body: Never { return fatalError() } }
struct Leaf: View { let draw: () -> Void; var body: Never { return fatalError() }; func render() { draw() } }
@resultBuilder enum ViewBuilder {
  static func buildExpression<V: View>(_ view: V) -> Leaf { Leaf { view.render() } }
  static func buildBlock(_ views: Leaf...) -> Leaf { Leaf { views.forEach { $0.render() } } }
  static func buildOptional(_ view: Leaf?) -> Leaf { view ?? Leaf {} }
  static func buildEither(first: Leaf) -> Leaf { first }
  static func buildEither(second: Leaf) -> Leaf { second }
}
@propertyWrapper struct State<Value> {
  final class Box { var value: Value; init(_ value: Value) { self.value = value } }
  let box: Box
  init(wrappedValue: Value) { box = Screen.keep { Box(wrappedValue) } }
  init(initialValue: Value) { box = Screen.keep { Box(initialValue) } }
  var wrappedValue: Value { get { box.value } nonmutating set { box.value = newValue } }
}
enum Alignment { case leading }
enum Prominence { case borderedProminent }
extension View { func buttonStyle(_ style: Prominence) -> Self { self }; func padding(_ size: Int) -> Self { self } }
struct Text: View { let text: String; init(verbatim: String) { text = verbatim }; init(_ text: String) { self.text = text }; var body: Never { return fatalError() }; func render() { Screen.texts.append(text) } }
struct Button: View { let action: () -> Void; init(_ title: String, action: @escaping () -> Void) { self.action = action }; var body: Never { return fatalError() }; func render() { Screen.presses.append(action) } }
struct Stack: View { let content: Leaf; init(alignment: Alignment = .leading, spacing: Int = 0, @ViewBuilder content: () -> Leaf) { self.content = content() }; var body: Never { return fatalError() }; func render() { content.render() } }
typealias VStack = Stack
typealias HStack = Stack
typealias ZStack = Stack
struct ForEach<Item, Key>: View { let items: [Item]; let content: (Item) -> Leaf; init(_ items: [Item], id: KeyPath<Item, Key>, @ViewBuilder content: @escaping (Item) -> Leaf) { self.items = items; self.content = content }; var body: Never { return fatalError() }; func render() { items.forEach { content($0).render() } } }
`

const COMPOSE = `
import kotlin.reflect.KProperty
interface PyreonModelProtocol
@Target(AnnotationTarget.FUNCTION, AnnotationTarget.TYPE, AnnotationTarget.PROPERTY_GETTER)
annotation class Composable
annotation class Serializable
object Screen {
  val texts = mutableListOf<String>()
  val presses = mutableListOf<() -> Unit>()
  val kept = mutableListOf<Any?>()
  var at = 0
  fun show(view: () -> Unit): String { texts.clear(); presses.clear(); at = 0; view(); return texts.joinToString("|") }
  fun run(view: () -> Unit) {
    kept.clear()
    println(show(view))
    for (press in presses.indices) { show(view); presses[press](); println(show(view)) }
  }
}
interface State<T> { val value: T }
class MutableState<T>(override var value: T) : State<T>
operator fun <T> State<T>.getValue(owner: Any?, property: KProperty<*>): T = value
operator fun <T> MutableState<T>.setValue(owner: Any?, property: KProperty<*>, next: T) { value = next }
fun <T> mutableStateOf(value: T) = MutableState(value)
fun <T> derivedStateOf(read: () -> T) = object : State<T> { override val value: T get() = read() }
@Suppress("UNCHECKED_CAST")
fun <T> remember(vararg keys: Any?, make: () -> T): T {
  val index = Screen.at++
  val before = Screen.kept.getOrNull(index) as Pair<List<Any?>, T>?
  if (before != null && before.first == keys.toList()) return before.second
  val made = make()
  if (index < Screen.kept.size) Screen.kept[index] = keys.toList() to made else Screen.kept.add(keys.toList() to made)
  return made
}
fun Text(text: String) { Screen.texts.add(text) }
fun Column(content: () -> Unit) { content() }
fun Row(content: () -> Unit) { content() }
class Rows { fun <T> items(items: List<T>, key: ((T) -> Any)? = null, content: (T) -> Unit) { items.forEach(content) } }
fun LazyColumn(content: Rows.() -> Unit) { Rows().content() }
fun Button(onClick: () -> Unit, content: () -> Unit) { Screen.presses.add(onClick) }
`

/** Every component of `source` whose name starts with `Case`, in order. */
export function casesOf(source: string): string[] {
  const names = [...source.matchAll(/^export function (Case\w+)\(\)/gm)].map((m) => m[1]!)
  if (names.length === 0) throw new Error('[Pyreon] this source has no case. A case is `export function CaseName() { … }`.')

  return names
}

/** What `run` prints for each case: the first render, then the render after each button. */
const byCase = (names: readonly string[], printed: string): Record<string, string[]> => {
  const parts = printed.split('== ').slice(1)

  return Object.fromEntries(names.map((name, i) => [name, parts[i]!.trimEnd().split('\n').slice(1)]))
}

export function runWebComponents(source: string): Record<string, string[]> {
  const compilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'h' }
  const js = ts.transpileModule(source, { compilerOptions }).outputText
  let kept: unknown[] = []
  let at = 0
  let inRender = false
  let texts: string[] = []
  let presses: (() => void)[] = []
  const signal = (first: unknown): unknown => {
    const make = (): unknown => {
      let value = first

      return Object.assign(() => value, { set: (next: unknown) => (value = next), update: (change: (v: unknown) => unknown) => (value = change(value)) })
    }
    if (!inRender) return make()
    if (at === kept.length) kept.push(make())

    return kept[at++]
  }
  const draw = (node: unknown): string => {
    if (Array.isArray(node)) return node.map(draw).join('')
    if (typeof node === 'function') return draw(node())

    return node === null || node === undefined || typeof node === 'boolean' ? '' : String(node)
  }
  // Children are made before their parent, so each tag gives back what draws it.
  type Draw = () => void
  const render = (children: readonly unknown[]): void => children.flat().forEach((c) => (c as Draw)())
  const h = (tag: unknown, props: Record<string, unknown> | null, ...children: unknown[]): Draw => {
    if (tag === 'Text') return () => void texts.push(draw(children))
    if (tag === 'Button') return () => void presses.push(props!.onPress as () => void)
    if (tag === 'For') return () => (props!.each as unknown[]).forEach((item) => (children[0] as (item: unknown) => Draw)(item)())
    if (tag === 'Stack') return () => render(children)

    return () => (tag as (props: unknown) => Draw)(props ?? {})()
  }
  // `model({ state }).views(…).actions(…).create()`: the state as signals, and what the two functions add to it.
  type Members = Record<string, unknown>
  const model = ({ state }: { state: Members }): unknown => {
    const self: Members = Object.fromEntries(Object.entries(state).map(([name, first]) => [name, signal(first)]))
    const add = (members: (self: Members) => Members): unknown => {
      Object.assign(self, members(self))

      return built
    }
    const built = { views: add, actions: add, create: () => self }

    return built
  }
  const modules: Record<string, unknown> = {
    '@pyreon/reactivity': { signal, computed: (read: () => unknown) => read },
    '@pyreon/state-tree': { model },
    '@pyreon/primitives': { Text: 'Text', Button: 'Button', Stack: 'Stack' },
    '@pyreon/core': { For: 'For' },
  }
  const exported: Record<string, () => Draw> = {}
  new Function('exports', 'require', 'h', js)(exported, (name: string) => modules[name], h)

  return Object.fromEntries(
    casesOf(source).map((name) => {
      kept = []
      const show = (): string => {
        texts = []
        presses = []
        at = 0
        inRender = true
        exported[name]!()()
        inRender = false

        return texts.join('|')
      }
      const shown = [show()]
      for (let press = 0; press < presses.length; press++) {
        show()
        presses[press]!()
        shown.push(show())
      }

      return [name, shown]
    }),
  )
}

/** The compiled source without its imports. Throws when the compile says anything: a case runs only as it is written. */
function emitted(source: string, target: 'swift' | 'kotlin'): string {
  const { code, warnings } = transform(source, { target, filename: 'app.tsx' })
  if (warnings.length > 0) throw new Error(`[Pyreon] the ${target} compile of the cases warns:\n${warnings.join('\n')}`)

  return code.replace(/^import .*$/gm, '')
}

export function runSwiftComponents(source: string): Record<string, string[]> {
  const names = casesOf(source)

  return byCase(names, runSwiftProgram(`${SWIFT_UI}\n${emitted(source, 'swift')}\n${names.map((name) => `print("== ${name}"); Screen.run { ${name}() }`).join('\n')}`))
}

export function runKotlinComponents(source: string): Record<string, string[]> {
  const names = casesOf(source)

  return byCase(names, runKotlinProgram(`${COMPOSE}\n${emitted(source, 'kotlin')}\nfun main() {\n${names.map((name) => `  println("== ${name}"); Screen.run { ${name}() }`).join('\n')}\n}`))
}
