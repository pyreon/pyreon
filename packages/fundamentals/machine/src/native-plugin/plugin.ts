// How `@pyreon/machine` crosses to native: `const m = createMachine({ initial, states })` becomes the
// `PyreonMachine` reactive container both runtimes ship (an `@State` on SwiftUI, a `remember {}` on
// Compose), seeded with the literal initial state and transition table. Method calls
// (`m.send` / `m.matches` / `m.can` / `m.nextEvents`) flow through unchanged because the runtime
// container defines them; `m()` reads the current state through Swift's `callAsFunction()` / Kotlin's
// `operator fun invoke()`, so the call keeps its parentheses (a bare identifier would be the container).

import {
  knownEntries,
  knownValue,
  requireNativeMember,
  staticPropKey,
  type CallRecognizer,
  type CompilerPlugin,
  type DeclEmitter,
  type EmitContext,
  type ExtDecl,
  type ParseContext,
  type ReceiverLowering,
  type ReceiverSite,
} from '@pyreon/native-compiler/plugin-api'
import { machineStubs } from './stubs'

// biome-ignore lint/suspicious/noExplicitAny: ESTree nodes are read structurally, as in the compiler.
type AnyNode = any

const MACHINE_TYPE = 'machine'
export const MACHINE_PLUGIN_NAME = '@pyreon/machine'

interface MachinePayload {
  readonly initial: string
  readonly transitions: Readonly<Record<string, Readonly<Record<string, string>>>>
}

const payloadOf = (decl: ExtDecl): MachinePayload => decl.payload as unknown as MachinePayload

const text = (node: AnyNode | undefined): string | undefined => (node?.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined)

/**
 * Reads the `initial` state and the `states` (state → `on` → event → next state), each written here or as a constant the
 * build knows. A transition it cannot read is reported; without a config, an initial state or states it declines, and a
 * read of the machine is a build error.
 */
const recognizeMachine: CallRecognizer = (_call, ctx) => {
  const where = `createMachine declaration \`${ctx.declName}\``
  const declined = (why: string): null => {
    ctx.report(`${where}: ${why}`)

    return null
  }
  const config = knownValue(ctx.args[0], ctx)
  if (config?.type !== 'ObjectExpression') {
    return declined('config argument is not an object literal, or a constant holding one — the build needs the { initial, states } it is given to bake the transition table.')
  }

  const options = knownEntries(config, { where: `${where}: config`, lost: IGNORED }, ctx)
  const initial = text(knownValue(options.get('initial'), ctx))
  if (!initial) return declined('`initial` field is missing or not a string literal — required to seed PyreonMachine.')
  const states = knownValue(options.get('states'), ctx)
  if (states?.type !== 'ObjectExpression') {
    return declined('`states` field is missing or not an object literal, or a constant holding one — required to bake the transition table.')
  }

  // An empty state (`done: {}`) is a valid terminal state.
  const transitions: Record<string, Record<string, string>> = {}
  for (const [state, value] of knownEntries(states, { where: `${where}: \`states\``, lost: IGNORED }, ctx)) {
    const written = knownValue(value, ctx)
    transitions[state] = {}
    if (written?.type === 'ObjectExpression') readStateTransitions(written, { where: `${where}: state \`${state}\``, state, into: transitions[state] }, ctx)
    else ctx.report(`${where}: state \`${state}\` is not an object literal — it lowers as a state with NO transitions on iOS and Android.`)
  }

  return { type: MACHINE_TYPE, payload: { initial, transitions } }
}

const IGNORED = 'what it carries is IGNORED on iOS and Android. Write it out literally.'

/** One state of the table, and where its transitions go. */
interface StateSite {
  readonly where: string
  readonly state: string
  readonly into: Record<string, string>
}

/** One state's `on` as event → next state; every entry that cannot lower is reported. */
function readStateTransitions(state: AnyNode, site: StateSite, ctx: ParseContext): void {
  const { where } = site
  for (const [key, value] of knownEntries(state, { where, lost: IGNORED }, ctx)) {
    if (key !== 'on') {
      // An `always` transition never fires, an `entry` never runs.
      ctx.report(`${where} key \`${key}\` has no native lowering and is IGNORED on iOS and Android — only \`on: { EVENT: 'next' }\` transitions lower.`)
      continue
    }
    const events = knownValue(value, ctx)
    if (events?.type === 'ObjectExpression') readEventTransitions(events, site, ctx)
    else ctx.report(`${where} \`on\` must be an object literal to lower to native — its transitions are IGNORED, so send() does nothing in this state on iOS and Android.`)
  }
}

/**
 * The events of one `on: { … }`. `{ target: 'open' }` is the transition written as an object. Anything more (a `guard`,
 * `actions`, a list of candidates) has no native form.
 */
function readEventTransitions(events: AnyNode, { where, state, into }: StateSite, ctx: ParseContext): void {
  for (const [event, value] of knownEntries(events, { where: `${where} \`on\``, lost: 'its transitions are IGNORED on iOS and Android.' }, ctx)) {
    const next = knownValue(value, ctx)
    const target = text(next) ?? targetOnly(next, ctx)
    if (target !== undefined) into[event] = target
    else {
      ctx.report(
        `createMachine declaration \`${ctx.declName}\`: transition \`${state}\` --${event}--> must be a state name or \`{ target: 'state' }\` to lower to native — a guarded / multi-target / action-carrying transition is IGNORED, so send('${event}') does nothing in \`${state}\` on iOS and Android.`,
      )
    }
  }
}

/** The target of a transition that is written as an object and holds nothing else. */
function targetOnly(node: AnyNode | undefined, ctx: ParseContext): string | undefined {
  const [only, ...more] = node?.type === 'ObjectExpression' ? (node.properties as AnyNode[]) : []

  return more.length === 0 && staticPropKey(only) === 'target' ? text(knownValue(only.value, ctx)) : undefined
}

/** The expression that makes the container, as each target writes it. */
const instance = {
  swift(decl: ExtDecl, ctx: EmitContext): string {
    const { initial, transitions } = payloadOf(decl)
    const lit = ctx.stringLiteral
    const entries = Object.entries(transitions)
      .map(([state, events]) => {
        const eventEntries = Object.entries(events)
          .map(([event, next]) => `${lit(event)}: ${lit(next)}`)
          .join(', ')
        // An empty inner event map is `[:]`: a bare `[]` parses as an empty Array and fails typecheck against `[String: String]`.
        return `${lit(state)}: ${eventEntries === '' ? '[:]' : `[${eventEntries}]`}`
      })
      .join(', ')

    return `PyreonMachine(initial: ${lit(initial)}, transitions: ${entries === '' ? '[:]' : `[${entries}]`})`
  },
  kotlin(decl: ExtDecl, ctx: EmitContext): string {
    const { initial, transitions } = payloadOf(decl)
    const lit = ctx.stringLiteral
    const entries = Object.entries(transitions)
      .map(([state, events]) => {
        const ev = Object.entries(events)
          .map(([event, next]) => `${lit(event)} to ${lit(next)}`)
          .join(', ')

        return `${lit(state)} to ${ev === '' ? 'mapOf()' : `mapOf(${ev})`}`
      })
      .join(', ')

    return `PyreonMachine(initial = ${lit(initial)}, transitions = ${entries === '' ? 'mapOf()' : `mapOf(${entries})`})`
  },
}

const machineDecl: DeclEmitter = {
  // The declaration was a closed `machine` compiler kind before it moved here; the struct names the
  // compiler derives from a declaration's shape hash it under that name, so emitted names did not move.
  legacyKind: MACHINE_TYPE,
  shared: { calls: ['createMachine'], ...instance },
  state: { property: 'state', changedBy: ['send'] },
  swift: (decl, ctx) => `@State private var ${ctx.ident(decl.name)} = ${instance.swift(decl, ctx)}`,
  kotlin: (decl, ctx) => `val ${ctx.ident(decl.name)} = remember { ${instance.kotlin(decl, ctx)} }`,
}

/**
 * `m()` — the zero-argument call on the machine binding itself — keeps its parentheses on both targets:
 * the container is read through `callAsFunction()` / `invoke()`, so dropping them would emit the
 * container where the author wrote the current state. Everything else on the binding flows through.
 */
function readMachine(site: ReceiverSite, ctx: { ident(name: string): string }): string | undefined {
  requireNativeMember(site, 'createMachine', ['send', 'matches', 'can', 'nextEvents'])
  if (site.kind !== 'call') return undefined
  const { callee, args } = site.expr
  if (args.length !== 0 || callee.kind !== 'identifier' || callee.name !== site.receiver.name) return undefined

  return `${ctx.ident(callee.name)}()`
}

const machineReceiver: ReceiverLowering = {
  swift: { expr: readMachine },
  kotlin: { expr: readMachine },
}

/**
 * The `@pyreon/machine` native plugin. Shipped by `@pyreon/machine` itself and discovered from its
 * manifest (`pyreon.native.plugin`) when a source file imports the package.
 */
export const machinePlugin: CompilerPlugin = {
  name: MACHINE_PLUGIN_NAME,
  apiVersion: 2,
  modules: ['@pyreon/machine'],
  calls: { createMachine: recognizeMachine },
  decls: { [MACHINE_TYPE]: machineDecl },
  receivers: { [MACHINE_TYPE]: machineReceiver },
  stubs: machineStubs,
}
