/**
 * The native type of a `computed`, and the warning when it has none (#5212).
 *
 * A computed's type is inferred from its body. The declaration the author wrote — `computed<T>(…)`, or the arrow's
 * return annotation `computed((): T => …)` — only FILLS what the inference left unknown, and only where the value
 * there takes its type from its context: an empty `[]`, a literal, a nil, or a body local seeded from one
 * (`declaredTypeCanFill` in infer-type.ts). That declaration used to be dropped by the parser, so `computed<Item[]>(()
 * => [])` emitted `private var items: Any` on Swift and passed `check` silently; every use of it as a collection then
 * failed in Xcode.
 *
 * Every part the inference knows is kept, even under a declaration that says otherwise: it is what the emitted body
 * is (an integer the expression computes stays `Int` under a `number` declaration, which would otherwise not compile
 * against `Double`). And a value the compiler cannot type for another reason — a plugin's read such as `flow.nodes()`,
 * an untyped helper or signal — already has a native type of its own, which the declaration may contradict
 * (`computed<N[]>(() => flow.nodes())` is natively a `[PyreonFlowNode<…>]`, never an `[N]`), so the declaration is not
 * used there: emitting it would be a type the value cannot be assigned to.
 */
import type { TypeIR } from './types'

/** The computed's type: the inference, with its unknown parts filled from the declaration when `canFill`. */
export function computedTypeOf(declared: TypeIR | undefined, inferred: TypeIR, canFill: boolean): TypeIR {
  if (declared === undefined || !canFill) return inferred

  return fillUnknown(declared, inferred)
}

/** `inferred` with each `unknown` part replaced by the declaration's part at the same place; known parts are kept. */
function fillUnknown(declared: TypeIR, inferred: TypeIR): TypeIR {
  if (inferred.kind === 'unknown') return declared
  if ((inferred.kind === 'array' || inferred.kind === 'set') && declared.kind === inferred.kind) {
    const element = fillUnknown(declared.element, inferred.element)

    return element === inferred.element ? inferred : { ...inferred, element }
  }
  if (inferred.kind === 'map' && declared.kind === 'map') {
    const key = fillUnknown(declared.key, inferred.key)
    const value = fillUnknown(declared.value, inferred.value)

    return key === inferred.key && value === inferred.value ? inferred : { kind: 'map', key, value }
  }

  return inferred
}

/** Swift spells an untyped value `Any`; `annotation` is the type text a computed property was given. */
export function swiftAnnotationIsUntyped(annotation: string): boolean {
  return /\bAny\b/.test(annotation)
}

/**
 * The warning for a computed whose Swift type still contains `Any`. `canFill` says whether a declared type would be
 * used (the value takes its type from context); when it would not, the warning must not send the author to declare
 * one, which would leave the build exactly as broken.
 */
export function untypedComputedWarning(name: string, declared: TypeIR | undefined, annotation: string, canFill: boolean): string {
  const what = annotation === 'Any' ? '`Any`' : `\`${annotation}\``
  const fix = !canFill
    ? `${declared === undefined ? 'A declared type would not change that' : 'Its declared type is not used'}: the value comes from an expression the compiler cannot type here (a plugin's read, an untyped helper or signal), which has a native type of its own that a declaration could contradict. Derive what you need inside the computed (\`computed(() => flow.nodes().length)\`), or read the expression where it is used.`
    : declared === undefined
      ? `Give it the type it returns: \`computed<T>(() => …)\` or \`computed((): T => …)\`.`
      : `Its declared type has a part with no native equivalent (\`any\`, \`unknown\`, or a type the compiler cannot map); declare a concrete type.`

  return `The computed \`${name}\` has a type the compiler could not infer, so on Swift it is typed ${what}: reading it as a collection, a number or an object (\`.count\`, \`ForEach\`, a field) does not compile, and \`check\` cannot see that. ${fix}`
}
