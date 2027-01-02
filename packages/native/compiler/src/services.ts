/**
 * Service descriptors — plain "service container" hooks as DATA.
 *
 * A *plain* service is a hook whose whole lowering is "hold one runtime
 * container for the component's lifetime": `const share = useShare()` becomes
 * an `@State` `PyreonShare()` on iOS and a remembered `PyreonShare(ctx)` on
 * Android, and every later call (`share.text("hi")`) flows through UNCHANGED —
 * no `.value` rewrite, no argument transformation, no reactive field, no
 * lifecycle. Before this module each such hook was a recognizer branch in
 * `parse.ts`, a `DeclIR` union member, and one emit branch per target, all
 * restating the same shape. Now a plain service is ONE entry in the library's
 * plugin (`@pyreon/hooks`' `native-plugin.ts`);
 * the parser lowers it to the generic `{ kind: 'service', hook }` declaration
 * and both emitters render it from the descriptor.
 *
 * Satellite behaviour has a small DATA vocabulary on the same descriptor, so a
 * service that is more than a bare container is still one entry:
 *
 *   - `accessorReads` — members the web reads as accessors (`clip.copied()`)
 *     but the native container stores as properties; the call's parens drop on
 *     both targets.
 *   - `callRead` — the property a BARE call of the container reads
 *     (`net()` → `net.isOnline`).
 *   - `kotlinState` — members that are Compose `MutableState` on Kotlin, so a
 *     read appends `.value` (Swift's @Observable needs no rewrite).
 *   - `lifecycle` — a reactive monitor whose `start()` MUST be called, or the
 *     hook renders its initial value forever (the never-wired class). Swift
 *     attaches `.onAppear`/`.onDisappear`; Kotlin's `rememberPyreonX()`
 *     factory self-installs, which is why the descriptor's Kotlin line names it.
 *   - `destructure` — `const { copy } = useX()` aliases onto the container.
 *   - `optionalFields` — members the runtimes declare optional, for typing.
 *
 * Deliberately NOT here (they stay hand-written): `useDatabase` (its `insert`
 * and Swift argument-label rewrites are call LOGIC, not data), `useWebSocket`
 * (constructor argument taken from the call + auto-connect synthesis), and
 * services with a struct-typed generic (`useAuth<T>`, `useFetch<T>`,
 * `useStream<T>`).
 */

import type { TypeIR } from './types'

/**
 * A service container's `error` is an error OBJECT on both runtimes (`Error?`
 * on Swift, `Throwable?` on Kotlin) and on the web — never a string, so the
 * nil test is the faithful lowering of a JS truthiness check on it.
 */
export const ERROR_OBJECT: TypeIR = { kind: 'typeRef', name: 'Error', args: [] }

/** The methods of a container that the platform answers later (`async` in Swift, `suspend` in Kotlin); `all` where nothing else is known. */
export type AsyncMethods = readonly string[] | 'all'

export interface ServiceDescriptor {
  /** The hook the author calls, e.g. `useShare`. */
  readonly hook: string
  /**
   * The decl kind this hook lowered to BEFORE it was a descriptor. A module's
   * synthesized-struct suffix (`__Obj0_ab12cd`) hashes the parsed IR
   * (`moduleTag`), so moving a hook onto the generic `service` declaration
   * would rename every anonymous struct in every file that uses it — output
   * that is otherwise byte-identical. `moduleTag` hashes a service decl as
   * `{ kind: legacyKind, name }` so the names hold. Droppable the next time
   * the golden is deliberately re-baselined.
   */
  readonly legacyKind: string
  /**
   * Swift initialiser expression, placed after `@State private var <id> = `.
   * Emitted verbatim.
   */
  readonly swift: string
  /**
   * Kotlin declaration lines, emitted in order and joined with `\n  `. `{id}`
   * is replaced by the declaration's Kotlin identifier (every occurrence), so a
   * descriptor may hoist a composition-local into a sibling val
   * (`val {id}Ctx = LocalContext.current`) or wire a launcher after the `val`.
   * A line carries its OWN extra indentation, so a continuation line renders
   * exactly as the hand-written emit did.
   */
  readonly kotlin: readonly string[]
  /**
   * Members the web reads as ACCESSORS (`copied()`) that the native container
   * stores as properties: a zero-argument member call of one lowers to the
   * property read on BOTH targets (Kotlin appends `.value` for members also
   * listed in `kotlinState`).
   */
  readonly accessorReads?: readonly string[]
  /**
   * The property a BARE zero-argument call of the container reads — web
   * accessors like `useOnline()` are called (`net()`); natively it is a
   * property (`net.isOnline`, + `.value` on Kotlin when listed in `kotlinState`).
   */
  readonly callRead?: string
  /**
   * The value type a bare call of the container yields (`net()` is a Bool, `app()` a String). Without it the call
   * infers as `unknown`, so `'Online: ' + net()` emits a raw `String + Bool` that swiftc rejects, and a condition on
   * it is not narrowed. Declare it whenever `callRead` is set.
   */
  readonly callReadType?: TypeIR
  /**
   * Members that are Compose `MutableState` on Kotlin: a read — member form or
   * zero-argument call form — appends `.value`. Members NOT listed read bare
   * (plain getters, methods). Swift's @Observable properties need no rewrite.
   */
  readonly kotlinState?: readonly string[]
  /**
   * A reactive monitor that must be started or the hook ships frozen at its
   * initial value. `'start-stop'` → Swift `.onAppear { x.start() }` +
   * `.onDisappear { x.stop() }`; `'start'` → `.onAppear` only; `'stop'` →
   * `.onDisappear { x.stop() }` only (a container the app starts itself, such
   * as the permission-gated geolocation watch, still ends with the screen, as
   * the web hook's cleanup ends it). Kotlin has no emit-side wiring: its
   * descriptor line is the self-installing `rememberPyreon<Container>()`
   * factory, which owns the same teardown.
   */
  readonly lifecycle?: 'start' | 'start-stop' | 'stop'
  /** `const { x } = useHook()` destructure aliases onto the container. */
  readonly destructure?: true
  /**
   * Members the runtimes declare optional, mapped to their value type — typed
   * as nullable so BOTH emitters wrap the interpolation and the condition
   * lowering fires (web renders nothing; native would print `Optional(…)`).
   */
  readonly optionalFields?: Readonly<Record<string, TypeIR>>
  /**
   * What a member METHOD returns, by name — the awaited value of `await picker.pick()`. Without it the result is
   * `unknown`, so `if (uri === null) return` cannot narrow what follows and every later use of `uri` reads the
   * runtime's optional where a value is required (swiftc: "value of optional type 'String?' must be unwrapped").
   */
  readonly methodReturns?: Readonly<Record<string, TypeIR>>
  /** The member methods that both runtimes answer later (`async` in Swift): `await` waits for these and for no other. */
  readonly asyncMethods?: AsyncMethods
  /**
   * The member methods that have finished when they return, in both runtimes: `await lock.request()` is right there. The
   * build names an `await` of any other one that gives nothing, because that one starts something and goes on.
   */
  readonly finishedMethods?: readonly string[]
  /**
   * A member METHOD's parameters, by name, in order. An argument is built as its parameter's type: an object literal
   * for a parameter typed as one of `structs` becomes that runtime type (`PyreonPaymentActions(purchase:restore:)`),
   * and so does the object literal a closure parameter returns (`pay.connect(() => ({ purchase, restore }))`). A
   * Swift argument label (`register:`) is written when the parameter names one. Without it the literal had no
   * contextual type and lowered to a tuple, which built on neither target (#5105).
   */
  readonly methodParams?: Readonly<Record<string, readonly ServiceParam[]>>
  /** The runtime structs `methodParams` names, with their fields in initialiser order. */
  readonly structs?: readonly RuntimeStruct[]
}

/** One parameter of a service method (`ServiceDescriptor.methodParams`). */
export interface ServiceParam {
  readonly type: TypeIR
  /** The Swift argument label, when the runtime declares one (`connect(register:)`). Kotlin passes by position. */
  readonly swiftLabel?: string
  /** The call may leave it out (`openUrl(url)`); the runtime method then uses its default. Only trailing parameters. */
  readonly optional?: true
}

/** A runtime struct a service method takes, built field by field from an object literal. */
export interface RuntimeStruct {
  /** The runtime type's name on both targets (`PyreonPaymentActions`). */
  readonly name: string
  /** The fields in initialiser order. An `optional` field may be left out; the initialiser's default applies. */
  readonly fields: readonly { readonly name: string; readonly type: TypeIR; readonly optional?: true }[]
}

/** Render a descriptor's Kotlin lines for a Kotlin identifier. */
export function renderKotlinService(s: ServiceDescriptor, id: string): string {
  return s.kotlin.map((line) => line.replaceAll('{id}', () => id)).join('\n  ')
}
