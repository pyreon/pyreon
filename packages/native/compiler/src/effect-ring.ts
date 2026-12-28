// Effects that start one another: one effect that writes what it reads, or several in a ring.
//
// The web runs such a ring until nothing changes any more, and stops it after `EFFECT_PASSES` rounds. Natively a write
// inside `.onChange(of:)` / `DisposableEffect` comes back as the next redraw, so a ring that never settles would redraw
// for ever. A ring therefore gets a function that settles it at once, on both targets: each effect remembers what it read
// when it last started, and starts again while that has changed. What is remembered at the end is what the redraw then
// finds, so it starts nothing.

/** One effect as an emitter writes it. */
export interface EmittedEffect {
  /** The function its body became, in the target's spelling. */
  readonly fn: string
  /** The call that runs it once, the cleanup of the run before it included. */
  readonly run: string
  /** Its triggers, as the values the target compares. */
  readonly triggers: readonly string[]
  /** The same triggers as plain paths, with what the computeds among them are made of. */
  readonly reads: readonly string[]
  readonly writes: readonly string[]
  /** What a message calls it, ready to stand in a string of the target: `App (App.tsx:12:3)`. */
  readonly name: string
}

/** The rounds the web gives a ring to settle: one more, and it is stopped. `native-effect-rings-execute.test.ts` holds it to the number the web names. */
export const EFFECT_PASSES = 64

const stopped = (ring: readonly EmittedEffect[]): string =>
  `[Pyreon] ${ring.map((e) => e.name).join(' and ')}: effect() kept changing what it reads and was stopped after ${EFFECT_PASSES} rounds. Write the value only when it differs, or read it with .peek().`

/**
 * The rings among a component's effects, each in source order, with the effects a ring starts: on the web those run in
 * every round too. Rings that start the same effect settle together.
 */
export function effectRings<T extends EmittedEffect>(effects: readonly T[]): T[][] {
  const starts = effects.map((from) => effects.map((to) => to.triggers.length > 0 && from.writes.some((w) => to.reads.includes(w))))
  const all = [...effects.keys()]
  // Which effects are started from which, over any number of steps.
  for (const via of all) for (const from of all) for (const to of all) if (starts[from]![via] && starts[via]![to]) starts[from]![to] = true
  let rings: number[][] = []
  for (const i of all) {
    if (!starts[i]![i]) continue
    const started = all.filter((j) => starts[i]![j])
    const [touched, apart] = [true, false].map((shared) => rings.filter((ring) => ring.some((j) => started.includes(j)) === shared))
    rings = [...apart!, [...new Set([...touched!.flat(), ...started])].sort((a, b) => a - b)]
  }

  return rings.map((ring) => ring.map((i) => effects[i]!))
}

/** The function that settles `ring`, called after a change of what one of its effects reads. */
export function settleCall(ring: readonly EmittedEffect[]): string {
  return `${ring[0]!.fn}Settle()`
}

const startCall = (effect: EmittedEffect): string => `${effect.fn}Start()`

/** The calls that run `effect` when the view appears. From then on it takes part in its ring. */
export function appearCalls(effect: EmittedEffect, ring: readonly EmittedEffect[]): string {
  return `${startCall(effect)}; ${settleCall(ring)}`
}

/**
 * Compares what an effect reads now with what it read when it last started. A method, because Swift 6.1 does not take an
 * `any Equatable` for the `T` of a generic function here.
 */
export const SWIFT_SAME_READS = `private extension Equatable {
  func pyreonIsSame(_ other: any Equatable) -> Bool { self == other as? Self }
}
private func pyreonSameReads(_ now: [any Equatable], _ before: [any Equatable]) -> Bool {
  zip(now, before).allSatisfy { $0.pyreonIsSame($1) }
}`

export function swiftRingLines(ring: readonly EmittedEffect[]): string[] {
  const now = (e: EmittedEffect): string => `[${e.triggers.join(', ')}]`

  return [
    ...ring.flatMap((e) => [
      `@State private var ${e.fn}Read: [any Equatable]? = nil`,
      `private func ${e.fn}Start() { ${e.fn}Read = ${now(e)}; ${e.run} }`,
    ]),
    `private func ${settleCall(ring)} {`,
    `  for _ in 0...${EFFECT_PASSES} {`,
    `    var ran = false`,
    ...ring.map((e) => `    if let read = ${e.fn}Read, !pyreonSameReads(${now(e)}, read) { ${startCall(e)}; ran = true }`),
    `    if !ran { return }`,
    `  }`,
    `  print("${stopped(ring)}")`,
    ...ring.map((e) => `  if ${e.fn}Read != nil { ${e.fn}Read = ${now(e)} }`),
    `}`,
  ]
}

/** `cleanup`: the effect's function returns the cleanup of its run. */
export interface KotlinEffect extends EmittedEffect {
  readonly cleanup: boolean
}

/** The functions of `ring`. A local function is only seen below its declaration, so they stand before its first effect. */
export function kotlinRingLines(ring: readonly KotlinEffect[]): string[] {
  const now = (e: KotlinEffect): string => `listOf<Any?>(${e.triggers.join(', ')})`

  return [
    ...ring.flatMap((e) => [
      `val ${e.fn}Read = remember { arrayOf<List<Any?>?>(null) }`,
      ...(e.cleanup ? [`val ${e.fn}Cleanup = remember { arrayOf<(() -> Unit)?>(null) }`] : []),
      `fun ${e.fn}Start() {`,
      `  ${e.fn}Read[0] = ${now(e)}`,
      ...(e.cleanup ? [`  ${e.fn}Cleanup[0]?.invoke()`, `  ${e.fn}Cleanup[0] = ${e.run}`] : [`  ${e.run}`]),
      `}`,
    ]),
    `fun ${settleCall(ring)} {`,
    `  repeat(${EFFECT_PASSES} + 1) {`,
    `    var ran = false`,
    ...ring.map((e) => `    if (${e.fn}Read[0] != null && ${e.fn}Read[0] != ${now(e)}) { ${startCall(e)}; ran = true }`),
    `    if (!ran) return`,
    `  }`,
    `  println("${stopped(ring)}")`,
    ...ring.map((e) => `  if (${e.fn}Read[0] != null) ${e.fn}Read[0] = ${now(e)}`),
    `}`,
  ]
}

/** `effect` of `ring`, run when it enters the composition and settled with its ring when something it reads has changed. */
export function kotlinRingEffect(effect: KotlinEffect, ring: readonly KotlinEffect[]): string[] {
  return [
    `DisposableEffect(Unit) {`,
    `  ${appearCalls(effect, ring)}`,
    effect.cleanup ? `  onDispose { ${effect.fn}Cleanup[0]?.invoke(); ${effect.fn}Cleanup[0] = null }` : `  onDispose { }`,
    `}`,
    `DisposableEffect(${effect.triggers.join(', ')}) {`,
    `  ${settleCall(ring)}`,
    `  onDispose { }`,
    `}`,
  ]
}
