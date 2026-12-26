// Effects that write what they read, run for real: the same component on the web, in Swift and in Kotlin, and what each
// prints is compared line by line. The web settles such an effect before anything else happens, and stops one that never
// settles after a fixed number of rounds. Natively every round would be a redraw, for ever if it never settles, which no
// compiler and no look at the output finds.
//
// Honest limit: SwiftUI and Compose are stood in for by a few lines that redraw until nothing changes and then compare the
// `.onChange(of:)` values / `DisposableEffect` keys of two redraws, as both frameworks do. A device is not involved.
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { batch, computed, effect, signal } from '../../../../core/reactivity/src/index'
import { defineStore } from '../../../../fundamentals/store/src/index'
import { EFFECT_PASSES } from '../effect-ring'
import { canRunKotlinLite, canRunSwift, runKotlinProgram, runSwiftProgram } from './differential-harness'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftUIAvailable, isSwiftcAvailable, validateSwiftTypecheck } from '../validate'

const SRC = `import { batch, computed, effect, signal } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
import { defineStore } from '@pyreon/store'
import { Text } from '@pyreon/primitives'

const useRings = defineStore('rings', () => {
  const total = signal(1)
  const grow = () => { if (total() < 4) total.set(total() + 1) }
  return { total, grow }
})

export function WritesWhatItReads() {
  const n = signal(1)
  effect(() => { console.log('run ' + n()); if (n() < 5) n.set(n() + 1) })
  onMount(() => { console.log('mounted'); n.set(3) })
  return <Text>{n()}</Text>
}
export function WritesItThroughAFunction() {
  const n = signal(1)
  const save = () => { if (n() < 4) n.set(n() + 1) }
  effect(() => { console.log('run'); save() })
  onMount(() => { n.set(2) })
  return <Text>{n()}</Text>
}
export function WritesWhatAComputedIsMadeOf() {
  const n = signal(1)
  const next = computed(() => n() + 1)
  effect(() => { console.log('next ' + next()); if (next() < 5) n.set(next()) })
  onMount(() => { n.set(2) })
  return <Text>{n()}</Text>
}
export function WritesThroughAStore() {
  const rings = useRings()
  effect(() => { console.log('total ' + rings.store.total()); rings.store.grow() })
  onMount(() => { rings.store.total.set(3) })
  return <Text>{rings.store.total()}</Text>
}
export function KeepsItInRange() {
  const n = signal(1)
  effect(() => { console.log('run ' + n()); if (n() > 10) n.set(10) })
  onMount(() => { n.set(50) })
  return <Text>{n()}</Text>
}
export function HasACleanup() {
  const n = signal(1)
  effect(() => {
    const at = n()
    console.log('in ' + at)
    if (at < 3) n.set(at + 1)
    return () => { console.log('out ' + at) }
  })
  onMount(() => { n.set(2) })
  return <Text>{n()}</Text>
}
// On the web an effect that ran again stands last among those a value starts; natively they keep the order of the source.
// So their lines are compared one by one up to the mount, and by the last value each effect saw after it.
export function TwoInARing() {
  const a = signal(1)
  const b = signal(0)
  const plain = signal(0)
  effect(() => { console.log('a ' + a()); if (a() < 4) b.set(a() + 1) })
  effect(() => { console.log('plain ' + a()); plain.set(a()) })
  effect(() => { console.log('b ' + b()); if (b() > a()) a.set(b()) })
  onMount(() => { console.log('mounted'); a.set(2) })
  return <Text>{plain()}</Text>
}
export function WritesWithoutReading() {
  const n = signal(1)
  effect(() => { console.log('run'); batch(() => n.set(n.peek() + 1)) })
  onMount(() => { n.set(7) })
  return <Text>{n()}</Text>
}
export function NeverSettles() {
  const n = signal(1)
  effect(() => { console.log('again'); n.set(n() + 1) })
  onMount(() => { console.log('mounted'); batch(() => { n.set(0) }) })
  return <Text>{n()}</Text>
}
`

const NAMES = [...SRC.matchAll(/^export function (\w+)\(/gm)].map((m) => m[1]!)

/** What each component printed, by name. */
function sections(output: string): Record<string, string[]> {
  return Object.fromEntries(
    output
      .split(/^== /m)
      .slice(1)
      .map((part) => part.trim().split('\n'))
      .map(([name, ...lines]) => [name!, lines]),
  )
}

const saidByTheWeb: string[] = []

function runOnTheWeb(): Record<string, string[]> {
  const js = ts.transpileModule(SRC, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'h' },
  }).outputText
  const lines: string[] = []
  const say = (line: string): void => void lines.push(line)
  let mounts: (() => void)[] = []
  const stops: (() => void)[] = []
  const modules: Record<string, object> = {
    '@pyreon/reactivity': { batch, computed, signal, effect: (run: () => void) => stops.push(effect(run).dispose) },
    '@pyreon/core': { onMount: (run: () => void) => mounts.push(run) },
    '@pyreon/store': { defineStore },
    '@pyreon/primitives': { Text: 'Text' },
  }
  const components: Record<string, () => void> = {}
  new Function('exports', 'require', 'h', 'console', js)(components, (name: string) => modules[name], () => null, { log: say })
  const was = { error: console.error, warn: console.warn }
  console.error = console.warn = (...said: unknown[]) => void saidByTheWeb.push(said.map(String).join(' '))
  try {
    for (const name of NAMES) {
      say(`== ${name}`)
      mounts = []
      components[name]!()
      for (const run of mounts) run()
      for (const stop of stops.splice(0)) stop()
    }
  } finally {
    Object.assign(console, was)
  }

  return sections(`${lines.join('\n')}\n`)
}

const WEB = runOnTheWeb()

/** SwiftUI, as far as an effect needs it: a body evaluated again until no `.onChange(of:)` value differs. */
const SWIFT_UI = `import Observation
protocol View { associatedtype Body: View; @ViewBuilder var body: Body { get } }
extension Never: View { var body: Never { fatalError() } }
@resultBuilder enum ViewBuilder { static func buildBlock<V: View>(_ view: V) -> V { view } }
@propertyWrapper struct State<T> {
  final class Box { var value: T; init(_ value: T) { self.value = value } }
  let box: Box
  init(wrappedValue: T) { box = Box(wrappedValue) }
  var wrappedValue: T { get { box.value } nonmutating set { box.value = newValue } }
}
struct Text: View { init(verbatim: String) {}; var body: Never { fatalError() } }
struct Shown: View {
  var appear: [() -> Void] = [], disappear: [() -> Void] = []
  var changes: [(value: any Equatable, run: () -> Void)] = []
  var body: Never { fatalError() }
  func onAppear(_ run: @escaping () -> Void) -> Shown { var next = self; next.appear.append(run); return next }
  func onDisappear(_ run: @escaping () -> Void) -> Shown { var next = self; next.disappear.append(run); return next }
  func onChange<T: Equatable>(of value: T, _ run: @escaping () -> Void) -> Shown { var next = self; next.changes.append((value, run)); return next }
}
func ZStack<V: View>(@ViewBuilder _ content: () -> V) -> Shown { Shown() }
protocol PyreonStoreProtocol: AnyObject {}
extension Equatable { func isSame(_ other: any Equatable) -> Bool { self == other as? Self } }
func show<V: View>(_ name: String, _ view: V) {
  print("== " + name)
  var last = view.body as! Shown
  for run in last.appear { run() }
  for _ in 0..<1000 {
    let now = view.body as! Shown
    var changed = false
    for i in now.changes.indices where !now.changes[i].value.isSame(last.changes[i].value) { changed = true; now.changes[i].run() }
    last = now
    if !changed { for run in now.disappear { run() }; return }
  }
  print("never stops redrawing")
}
`

function swift(code: string): Record<string, string[]> {
  const emitted = code.replace(/^import .*$/gm, '').replace(/^@available.*$/gm, '')
  const all = NAMES.map((name) => `show("${name}", ${name}())`).join('\n')

  return sections(runSwiftProgram(`${SWIFT_UI}\n${emitted}\n${all}`))
}

/** Compose, as far as an effect needs it: a composition done again until no key differs, its effects run after it. */
const COMPOSE = `import kotlin.reflect.KProperty
annotation class Composable
interface PyreonStore
class MutableState<T>(var value: T)
class DerivedState<T>(val read: () -> T)
operator fun <T> MutableState<T>.getValue(owner: Any?, property: KProperty<*>): T = value
operator fun <T> MutableState<T>.setValue(owner: Any?, property: KProperty<*>, next: T) { value = next }
operator fun <T> DerivedState<T>.getValue(owner: Any?, property: KProperty<*>): T = read()
fun <T> mutableStateOf(value: T) = MutableState(value)
fun <T> derivedStateOf(read: () -> T) = DerivedState(read)
class Slot { var keys: List<Any?>? = null; var dispose: (() -> Unit)? = null }
class DisposableEffectScope { fun onDispose(run: () -> Unit): () -> Unit = run }
val slots = mutableListOf<Any?>()
var at = 0
val pending = mutableListOf<Pair<Slot, DisposableEffectScope.() -> (() -> Unit)>>()
val launched = mutableListOf<() -> Unit>()
@Suppress("UNCHECKED_CAST")
fun <T> remember(make: () -> T): T { if (at == slots.size) slots.add(make()); return slots[at++] as T }
fun DisposableEffect(vararg keys: Any?, run: DisposableEffectScope.() -> (() -> Unit)) {
  val slot = remember { Slot() }
  if (slot.keys != keys.toList()) { slot.keys = keys.toList(); pending.add(slot to run) }
}
fun LaunchedEffect(key: Any?, run: () -> Unit) { val slot = remember { Slot() }; if (slot.keys == null) { slot.keys = listOf(key); launched.add(run) } }
fun Text(text: String) {}
fun show(name: String, content: () -> Unit) {
  println("== " + name)
  slots.clear()
  repeat(1000) {
    at = 0
    content()
    if (pending.isEmpty() && launched.isEmpty()) { for (slot in slots) (slot as? Slot)?.dispose?.invoke(); return }
    val due = pending.toList(); pending.clear()
    for ((slot, _) in due.reversed()) slot.dispose?.invoke()
    for ((slot, run) in due) slot.dispose = DisposableEffectScope().run()
    for (run in launched.toList()) run()
    launched.clear()
  }
  println("never stops redrawing")
}
`

function kotlin(code: string): Record<string, string[]> {
  const emitted = code.replace(/^(?:import|package) .*$/gm, '')
  const all = NAMES.map((name) => `  show("${name}") { ${name}() }`).join('\n')

  return sections(runKotlinProgram(`${COMPOSE}\n${emitted}\nfun main() {\n${all}\n}`))
}

/** The web says a stopped effect in the console, natively it is printed among the rest. */
const STOPPED = /^\[Pyreon\] NeverSettles \(App\.tsx:\d+:\d+\): effect\(\) kept changing what it reads and was stopped after (\d+) rounds\./

/** What two platforms have to agree on: every line, and for `TwoInARing` after the mount the last value of each effect. */
function comparable(ran: Record<string, string[]>): Record<string, unknown> {
  const { TwoInARing, ...others } = ran
  const mounted = TwoInARing!.indexOf('mounted')
  const last = Object.fromEntries(TwoInARing!.slice(mounted + 1).map((line) => line.split(' ')))

  return {
    ...Object.fromEntries(Object.entries(others).map(([name, lines]) => [name, lines.filter((line) => !STOPPED.test(line))])),
    TwoInARing: [TwoInARing!.slice(0, mounted), last],
  }
}

const emit = (target: 'swift' | 'kotlin', source = SRC) => transform(source, { target, filename: 'App.tsx' })

describe('effects that start one another', () => {
  it('settle on the web before the component mounts, and are stopped when they never do', () => {
    const ran = WEB

    expect(ran.WritesWhatItReads).toEqual(['run 1', 'run 2', 'run 3', 'run 4', 'run 5', 'mounted', 'run 3', 'run 4', 'run 5'])
    expect(ran.NeverSettles!.length).toBeGreaterThan(EFFECT_PASSES)
    expect(comparable(ran).TwoInARing).toEqual([expect.arrayContaining(['a 4', 'plain 4', 'b 4']), { a: '4', b: '4', plain: '4' }])
    // The number of rounds is the web's own.
    expect(saidByTheWeb.join('\n')).toContain(`MAX_PASSES (${EFFECT_PASSES})`)
  })

  it.each(['swift', 'kotlin'] as const)('%s: nothing about them is a warning, and an effect that starts nothing keeps its plain form', (target) => {
    const { code, warnings } = emit(target)

    expect(warnings).toEqual([])
    expect(code.slice(code.indexOf('WritesWithoutReading'), code.indexOf('NeverSettles'))).not.toContain('Settle')
  })

  // Swift 6.1 refuses such a call, newer versions accept it: only this check sees it with every compiler.
  it('swift: a value of any type is not given to a generic function', () => {
    const { code } = emit('swift')

    expect(code).toContain('[any Equatable]')
    expect(code).not.toMatch(/func \w+<\w+: Equatable>\([^)]*any Equatable/)
  })

  it.runIf(isSwiftcAvailable())('compile in Swift, also against the real SwiftUI where it is installed', () => {
    const { code } = emit('swift')

    expect(validateSwiftWithStubs(code)).toMatchObject({ ok: true })
    // That check has no runtime package, which a store needs.
    const without = SRC.replace(/const useRings = [\s\S]*?\n\}\)\n/, '').replace(/export function WritesThroughAStore[\s\S]*?\n\}\n/, '')
    if (isSwiftUIAvailable()) expect(validateSwiftTypecheck(emit('swift', without).code)).toMatchObject({ ok: true })
  }, 180_000)

  it.runIf(isKotlincAvailable())('compile in Kotlin', () => expect(validateKotlin(emit('kotlin').code)).toMatchObject({ ok: true }), 180_000)

  it.skipIf(!canRunSwift())('in Swift, as on the web', () => {
    const ran = swift(emit('swift').code)

    expect(comparable(ran)).toEqual(comparable(WEB))
    expect(ran.NeverSettles!.map((line) => STOPPED.exec(line)?.[1]).filter(Boolean)).toEqual([String(EFFECT_PASSES), String(EFFECT_PASSES)])
  }, 180_000)

  it.skipIf(!canRunKotlinLite())('in Kotlin, as on the web', () => {
    const ran = kotlin(emit('kotlin').code)

    expect(comparable(ran)).toEqual(comparable(WEB))
    expect(ran.NeverSettles!.map((line) => STOPPED.exec(line)?.[1]).filter(Boolean)).toEqual([String(EFFECT_PASSES), String(EFFECT_PASSES)])
  }, 180_000)
})
