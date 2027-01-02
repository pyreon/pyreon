// Components that are PRESSED: each one is rendered on the web, in Swift and in Kotlin, its button is pressed (its field
// typed into), and the lines it prints are compared. The differential harness runs plain functions; this one runs what a
// component declares.
//
// The web runs a component once. SwiftUI and Compose run it again after a change, so with `presses` above one the native
// component runs once for every press, and a value that is not kept is lost between two of them.
//
// A state that changes while its component is drawn prints a line, which the web never has: Apple leaves a write to
// `@State` undefined there.
//
// Honest limit: the views are the compile gate's stubs with a button that presses itself, not SwiftUI and Compose.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { FIRST_PARTY_VALIDATE_OPTIONS } from '../../../../../scripts/native-first-party-plugins'
import { KOTLIN_COMPOSE_STUBS } from '../kotlin-stubs'
import { kotlinAugmentation, swiftAugmentation } from '../stub-augmentation'
import { SWIFT_UI_STUBS } from '../swift-stubs'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'

/** The exported components of a source, in its order. */
export const componentNames = (src: string): string[] => [...src.matchAll(/^export function (\w+)\(/gm)].map((m) => m[1]!)

/** What each component's press ran: the lines printed between its heading and the next one. */
function runs(output: string): Record<string, string> {
  const sections = output.split(/^== /m).slice(1)

  return Object.fromEntries(sections.map((s) => [s.slice(0, s.indexOf('\n')).trim(), s.slice(s.indexOf('\n') + 1).trim().split(/\s+/).join(',')]))
}

/** The components as JavaScript, rendered ONCE as the web does, each button pressed `presses` times. */
export function pressOnWeb(src: string, presses = 1): Record<string, string> {
  const js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'h' },
  }).outputText
  const lines: string[] = []
  const say = (line: string): void => void lines.push(line)
  const h = (type: unknown, props: Record<string, ((value?: string) => void) | undefined> | null, ...children: unknown[]): void => {
    for (const child of children) if (typeof child === 'function') child()
    if (type === 'Button') for (let i = 0; i < presses; i++) props?.onPress?.()
    else if (type === 'Field') props?.onChangeText?.('typed')
    else if (typeof type === 'function') type(props ?? {})
  }
  const auth = (): object => {
    let user: unknown = null

    return {
      user: () => user,
      signInSucceeded: (next: unknown) => void (user = next),
      signOut: () => {
        say('signOut')
        user = null
      },
    }
  }
  const modules: Record<string, object> = {
    '@pyreon/reactivity': { computed: (read: () => unknown) => read, signal: (value: unknown) => Object.assign(() => value, { set: (next: unknown) => void (value = next) }) },
    '@pyreon/hooks': { useAuth: auth, useClipboard: () => ({ copied: () => false }) },
    '@pyreon/store': {
      defineStore: (_: string, setup: () => object) => {
        const store = setup()

        return () => ({ store })
      },
    },
    '@pyreon/primitives': { Button: 'Button', Field: 'Field', Stack: 'Stack', Text: 'Text' },
  }
  const components: Record<string, (props: object) => void> = {}
  new Function('exports', 'require', 'h', 'console', js)(components, (name: string) => modules[name], h, { log: say })
  for (const name of componentNames(src)) {
    say(`== ${name}`)
    components[name]!({})
  }

  return runs(`${lines.join('\n')}\n`)
}

/** `text` with each piece of the stubs that does nothing replaced by one that acts; throws when a stub has changed. */
function acting(text: string, changes: readonly (readonly [from: string, to: string])[]): string {
  return changes.reduce((out, [from, to]) => {
    if (out.split(from).length !== 2) throw new Error(`[Pyreon] the stubs no longer hold exactly one:\n${from}`)

    return out.replace(from, () => to)
  }, text)
}

function build(tool: string, args: string[], cwd: string): void {
  try {
    execFileSync(tool, args, { cwd, stdio: 'pipe' })
  } catch (e) {
    throw new Error(`the output does not compile:\n${String((e as { stderr?: unknown }).stderr ?? e)}`, { cause: e })
  }
}

function inTempDir<T>(run: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-press-'))
  try {
    return run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The stubs leave these out; the real ones are linked. */
const RUNTIME = join(__dirname, '../../../runtime-swift/Sources/PyreonRuntime')
const COLLECTIONS = join(RUNTIME, 'PyreonCollections.swift')
const keptBox = (): string => readFileSync(join(RUNTIME, 'PyreonKept.swift'), 'utf8').replace('import SwiftUI\n', '')

const CHANGED_WHILE_DRAWN = 'state-changed-while-drawn'

const SWIFT_ACTS = [
  // A builder's part keeps the views it was built from, so a component inside a body is rendered too.
  ['public struct AnyStubView: View { public init() {}; public typealias Body = Never }', 'public struct AnyStubView: View { let show: () -> Void; public init() { show = {} }; init(_ show: @escaping () -> Void) { self.show = show }; public typealias Body = Never }'],
  ['buildExpression<C: View>(_ e: C) -> AnyStubView { AnyStubView() }', 'buildExpression<C: View>(_ e: C) -> AnyStubView { AnyStubView { render(e) } }'],
  ['buildBlock(_ parts: AnyStubView...) -> AnyStubView { AnyStubView() }', 'buildBlock(_ parts: AnyStubView...) -> AnyStubView { AnyStubView { for part in parts { part.show() } } }'],
  ['  public init(_ title: String, action: @escaping () -> Void) {}\n}\npublic struct Toggle', '  public init(_ title: String, action: @escaping () -> Void) { let drawing = isDrawing; isDrawing = false; action(); isDrawing = drawing }\n}\npublic struct Toggle'],
  ['public struct TextField: View {\n  public init(_ title: String, text: Binding<String>) {}', 'public struct TextField: View {\n  public init(_ title: String, text: Binding<String>) { let drawing = isDrawing; isDrawing = false; text.wrappedValue = "typed"; isDrawing = drawing }'],
  ['  public init(wrappedValue: Value) {}\n', '  private let box: StubBox<Value>\n  public init(wrappedValue: Value) { box = StubBox(wrappedValue) }\n'],
  ['  public init(initialValue value: Value) {}\n  public var wrappedValue: Value { get { fatalError() } nonmutating set {} }\n  public var projectedValue: Binding<Value> { fatalError() }\n}', '  public init(initialValue value: Value) { box = StubBox(value) }\n  public var wrappedValue: Value { get { box.value } nonmutating set { if isDrawing { print("' + CHANGED_WHILE_DRAWN + '") }; box.value = newValue } }\n  public var projectedValue: Binding<Value> { Binding(get: { box.value }, set: { box.value = $0 }) }\n}\nfinal class StubBox<Value> { var value: Value; init(_ value: Value) { self.value = value } }'],
  ['  public init(get: @escaping () -> Value, set: @escaping (Value) -> Void) {}\n  public var wrappedValue: Value { get { fatalError() } nonmutating set {} }', '  private let read: () -> Value\n  private let write: (Value) -> Void\n  public init(get: @escaping () -> Value, set: @escaping (Value) -> Void) { read = get; write = set }\n  public var wrappedValue: Value { get { read() } nonmutating set { write(newValue) } }'],
  ['  public init(alignment: HorizontalAlignment = .center, spacing: Double? = nil, @ViewBuilder content: () -> Content) {}\n  public typealias Body = Never\n}\npublic struct HStack', '  public let body: Content\n  public init(alignment: HorizontalAlignment = .center, spacing: Double? = nil, @ViewBuilder content: () -> Content) { body = content() }\n}\npublic struct HStack'],
  ['pyreonOptionalText<T>(_ v: T?, _ absent: String) -> String { "" }', 'pyreonOptionalText<T>(_ v: T?, _ absent: String) -> String { v.map { "\\($0)" } ?? absent }'],
  ['pyreonText(_ parts: String...) -> String { "" }', 'pyreonText(_ parts: String...) -> String { parts.joined() }'],
  ['pyreonSub(_ a: Int, _ b: Int) -> Int { a }', 'pyreonSub(_ a: Int, _ b: Int) -> Int { a - b }'],
  ['pyreonAdd(_ a: Int, _ b: Int) -> Int { a }', 'pyreonAdd(_ a: Int, _ b: Int) -> Int { a + b }'],
  ['pyreonMul(_ a: Int, _ b: Int) -> Int { a }', 'pyreonMul(_ a: Int, _ b: Int) -> Int { a * b }'],
  ['pyreonSplit(_ s: String, _ separator: String, _ limit: Int? = nil) -> [String] { [] }', 'pyreonSplit(_ s: String, _ separator: String, _ limit: Int? = nil) -> [String] { s.components(separatedBy: separator) }'],
  ['public func signOut() {}', 'public func signOut() { print("signOut"); user = nil }'],
  ['public func signInSucceeded(_ user: User) {}', 'public func signInSucceeded(_ user: User) { self.user = user }'],
] as const

/** The Swift output, pressed: one view whose body is evaluated `presses` times, as SwiftUI does after a change. */
export function pressInSwift(src: string, presses = 1): Record<string, string> {
  const code = transform(src, { target: 'swift' }).code!

  return inTempDir((dir) => {
    writeFileSync(join(dir, 'Stubs.swift'), acting(SWIFT_UI_STUBS, SWIFT_ACTS) + keptBox() + swiftAugmentation(FIRST_PARTY_VALIDATE_OPTIONS, code))
    writeFileSync(join(dir, 'App.swift'), `import Foundation\nimport Observation\n${code.replace(/^import (?:SwiftUI|PyreonRuntime|PyreonRouter)\s*$/gm, '')}`)
    // A view's body is a view: rendered until one has no body of its own.
    const body = 'isDrawing = true; let body = view.body; isDrawing = false; render(body)'
    const render = `var isDrawing = false\nfunc render<V: View>(_ view: V) { if let parts = view as? AnyStubView { parts.show() } else if V.Body.self != Never.self { ${body} } }`
    writeFileSync(join(dir, 'Render.swift'), `${render}\n`)
    writeFileSync(join(dir, 'main.swift'), `${componentNames(src).map((name, i) => `print("== ${name}"); let v${i} = ${name}(); for _ in 1...${presses} { render(v${i}) }`).join('\n')}\n`)
    const target = process.platform === 'darwin' ? ['-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macosx14.0`] : []
    build('swiftc', [...target, '-module-cache-path', join(dir, 'ModuleCache'), '-o', 'run', 'Stubs.swift', 'App.swift', 'Render.swift', 'main.swift', COLLECTIONS], dir)

    return runs(execFileSync(join(dir, 'run'), { encoding: 'utf8' }))
  })
}

const KOTLIN_ACTS = [
  // `remember` keeps its value by its place in the composable, as Compose does.
  ['@Composable\nfun <T> remember(calculation: () -> T): T = calculation()\n', '@Composable\n@Suppress("UNCHECKED_CAST")\nfun <T> remember(calculation: () -> T): T { if (slot == kept.size) kept.add(calculation()); return kept[slot++] as T }\nval kept = mutableListOf<Any?>()\nvar slot = 0\n'],
  ['  colors: ButtonColorsStub = ButtonColorsStub(),\n  content: @Composable () -> Unit,\n) {\n  content()\n}', '  colors: ButtonColorsStub = ButtonColorsStub(),\n  content: @Composable () -> Unit,\n) {\n  val drawing = isDrawing; isDrawing = false\n  onClick()\n  isDrawing = drawing\n  content()\n}'],
  ['  // Type-check-only stub. Real Compose Material renders an outlined\n', '  val drawing = isDrawing; isDrawing = false\n  onValueChange("typed")\n  isDrawing = drawing\n'],
  ['fun pyreonOptionalText(value: Any?, absent: String): String = ""', 'fun pyreonOptionalText(value: Any?, absent: String): String = value?.toString() ?: absent'],
  ['fun pyreonSub(a: Long, b: Long): Long = a\n', 'fun pyreonSub(a: Long, b: Long): Long = a - b\n'],
  ['fun pyreonAdd(a: Long, b: Long): Long = a\n', 'fun pyreonAdd(a: Long, b: Long): Long = a + b\n'],
  ['fun pyreonMul(a: Long, b: Long): Long = a\n', 'fun pyreonMul(a: Long, b: Long): Long = a * b\n'],
  ['  override var value: T = initial\n', `  override var value: T = initial\n    set(next) { if (isDrawing) println("${CHANGED_WHILE_DRAWN}"); field = next }\n`],
  ['fun <T> derivedStateOf(block: () -> T): State<T> = MutableState(block())\n', 'fun <T> derivedStateOf(block: () -> T): State<T> = object : State<T>() { override val value: T get() = block() }\nvar isDrawing = false\n'],
  ['limit: Long? = null): List<String> = listOf(s)', 'limit: Long? = null): List<String> = s.split(separator)'],
  ['fun signOut() {}', 'fun signOut() { println("signOut"); user.value = null }'],
  ['fun signInSucceeded(user: User) {}', 'fun signInSucceeded(user: User) { this.user.value = user }'],
] as const

/** The Kotlin output, pressed: one composable run `presses` times, as Compose does after a change. */
export function pressInKotlin(src: string, presses = 1): Record<string, string> {
  const code = transform(src, { target: 'kotlin' }).code!

  return inTempDir((dir) => {
    writeFileSync(join(dir, 'Stubs.kt'), acting(KOTLIN_COMPOSE_STUBS, KOTLIN_ACTS) + kotlinAugmentation(FIRST_PARTY_VALIDATE_OPTIONS, code))
    writeFileSync(join(dir, 'App.kt'), code)
    writeFileSync(join(dir, 'Main.kt'), `fun main() {\n${componentNames(src).map((name) => `  println("== ${name}"); kept.clear(); repeat(${presses}) { slot = 0; isDrawing = true; ${name}(); isDrawing = false }`).join('\n')}\n}\n`)
    build('kotlinc', ['-nowarn', 'Stubs.kt', 'App.kt', 'Main.kt', '-include-runtime', '-d', 'run.jar'], dir)

    return runs(execFileSync(jvmPath()!, ['-cp', 'run.jar', 'MainKt'], { cwd: dir, encoding: 'utf8' }))
  })
}
