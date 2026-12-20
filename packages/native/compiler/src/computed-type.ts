/**
 * The native type of a `computed`, and the warning when it has none (#5212).
 *
 * A computed's type is inferred from its body. When the inference cannot complete it (a read of something the compiler
 * cannot type, an empty `[]`), the declaration the author wrote — `computed<T>(…)`, or the arrow's return annotation
 * `computed((): T => …)` — fills it. That declaration used to be dropped by the parser, so `computed<Item[]>(() =>
 * q.data()?.items ?? [])` emitted `private var items: Any` on Swift and passed `check` silently; every use of it as a
 * collection then failed in Xcode.
 *
 * A complete inference is kept even when a declaration exists: it is what the emitted body is (an integer the
 * expression computes stays `Int` under a `number` declaration, which would otherwise not compile against `Double`).
 */
import { fullyKnown } from './type-unify'
import type { TypeIR } from './types'

/** The computed's type: the inference when it is complete, else the declared type when there is one. */
export function computedTypeOf(declared: TypeIR | undefined, inferred: TypeIR): TypeIR {
  if (declared === undefined || fullyKnown(inferred) || !fullyKnown(declared)) return inferred

  return declared
}

/** Swift spells an untyped value `Any`; `annotation` is the type text a computed property was given. */
export function swiftAnnotationIsUntyped(annotation: string): boolean {
  return /\bAny\b/.test(annotation)
}

/** The warning for a computed whose Swift type still contains `Any`. */
export function untypedComputedWarning(name: string, declared: TypeIR | undefined, annotation: string): string {
  const what = annotation === 'Any' ? '`Any`' : `\`${annotation}\``
  const fix =
    declared === undefined
      ? `Give it the type it returns: \`computed<T>(() => …)\` or \`computed((): T => …)\`.`
      : `Its declared type has a part with no native equivalent (\`any\`, \`unknown\`, or a type the compiler cannot map); declare a concrete type.`

  return `The computed \`${name}\` has a type the compiler could not infer, so on Swift it is typed ${what}: reading it as a collection, a number or an object (\`.count\`, \`ForEach\`, a field) does not compile, and \`check\` cannot see that. ${fix}`
}
