/**
 * The names by which an app picks a native type for a number, a text or a boolean: `type Double = number`. TypeScript has
 * one type of number, so the name says which one is meant, and in native code it is that type itself. An app can have such
 * an alias in every file (each client that lathe writes has its own), and all of them keep the name.
 *
 * Anything else that an app calls so (`interface Double { … }`) has another name in native code (`type-names.ts`).
 */
type Scalar = 'number' | 'string' | 'boolean'

/** Each name, with the type of TypeScript that it stands for. */
export const NATIVE_SCALARS: ReadonlyMap<string, Scalar> = new Map([
  ['Int', 'number'],
  ['Long', 'number'],
  ['Double', 'number'],
  ['Float', 'number'],
  ['Bool', 'boolean'],
  ['Boolean', 'boolean'],
  ['String', 'string'],
])

/**
 * The names of numbers that are another one in native code. `Long` is Kotlin's word for the whole number that `Int` is on both
 * targets. `Float` has 32 bits and a number of TypeScript has 64, so it would lose digits, and neither language multiplies it by a Double.
 */
export const NUMBER_ALIASES: ReadonlyMap<string, string> = new Map([
  ['Long', 'Int'],
  ['Float', 'Double'],
])

const KEYWORDS: Readonly<Record<string, Scalar>> = { TSNumberKeyword: 'number', TSStringKeyword: 'string', TSBooleanKeyword: 'boolean' }

// oxc's ESTree output, read structurally.
// oxlint-disable-next-line typescript/no-explicit-any
type Node = any

/** Whether `type` is a `scalar`: the keyword, some of its values (`0 | 1`), one with a mark (`number & { unit: 'km' }`) or with a null. */
function isA(scalar: Scalar, type: Node): boolean {
  switch (type.type) {
    case 'TSParenthesizedType':
      return isA(scalar, type.typeAnnotation)
    case 'TSUnionType':
      return (type.types as Node[]).every((t) => t.type === 'TSNullKeyword' || t.type === 'TSUndefinedKeyword' || isA(scalar, t))
    case 'TSIntersectionType':
      return (type.types as Node[]).some((t) => isA(scalar, t))
    case 'TSLiteralType':
      // A union of words is an enum in native code.
      return scalar !== 'string' && typeof (type.literal.value ?? type.literal.argument?.value) === scalar
    case 'TSTypeReference':
      // Another alias: what it stands for can be in another file.
      return type.typeArguments == null
    default:
      return KEYWORDS[type.type] === scalar
  }
}

/** Whether the type that `declaration` declares is the native type of its name. */
export function isNativeScalar(declaration: Node): boolean {
  const scalar = NATIVE_SCALARS.get(declaration.id.name)

  return scalar !== undefined && declaration.type === 'TSTypeAliasDeclaration' && declaration.typeParameters == null && isA(scalar, declaration.typeAnnotation)
}
