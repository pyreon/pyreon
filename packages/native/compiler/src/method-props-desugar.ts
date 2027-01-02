/**
 * A method in a type of props, `{ send(text: string): void }`, is the function property `{ send: (text: string) => void }`
 * to TypeScript. It becomes that here, in place, before anything reads the members of a type: natively a component has one
 * field for each prop, and a method was none, without a message.
 *
 * Read is what a component says about its parameter: the type written there, or the object type of this file it names,
 * through other names (`type P = FormProps`) and `Readonly<…>` too.
 * Another type with methods stays as it is: it can describe what the app's own Swift or Kotlin class does
 * (`useNativeModule<{ ping(): void }>('Sdk')`).
 */

type AnyNode = Record<string, any> & { type?: string }

/** The types the components of the file give their props: as written, or the body of the alias or interface they name. */
function propsTypes(statements: readonly AnyNode[]): Set<AnyNode> {
  const declared = new Map<string, AnyNode>()
  const written: AnyNode[] = []
  for (const stmt of statements) {
    const declaration = (stmt.declaration ?? stmt) as AnyNode
    if (declaration.type === 'TSInterfaceDeclaration') declared.set(declaration.id.name as string, declaration.body)
    if (declaration.type === 'TSTypeAliasDeclaration') declared.set(declaration.id.name as string, declaration.typeAnnotation)
    // A component written as an arrow function is a function declaration by now (`component-forms.ts`).
    const type = declaration.type === 'FunctionDeclaration' && /^[A-Z]/.test(declaration.id?.name) ? declaration.params[0]?.typeAnnotation?.typeAnnotation : undefined
    if (type) written.push(type)
  }
  const objectType = (type: AnyNode, seen: ReadonlySet<AnyNode>): AnyNode => {
    const name = type.typeName?.name as string
    const next = (declared.get(name) ?? (name === 'Readonly' ? type.typeArguments?.params[0] : undefined)) as AnyNode | undefined

    return next === undefined || seen.has(next) ? type : objectType(next, new Set([...seen, next]))
  }

  return new Set(written.map((type) => objectType(type, new Set())))
}

/** Every list of members in `type`: its own, and those of the types written inside of it. */
function memberLists(type: unknown, lists: AnyNode[][] = []): AnyNode[][] {
  if (type === null || typeof type !== 'object') return lists
  const node = type as AnyNode
  if (node.type === 'TSInterfaceBody') lists.push(node.body)
  if (node.type === 'TSTypeLiteral') lists.push(node.members)
  for (const value of Object.values(node)) memberLists(value, lists)

  return lists
}

/** The parameters that a call gives. `this`, written as the first one, is only for TypeScript. */
export const withoutThis = (params: readonly AnyNode[]): AnyNode[] => params.filter((param) => param.name !== 'this')

function toProperties(members: readonly AnyNode[], warnings: string[]): void {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const member of members) {
    if (member.type !== 'TSMethodSignature' || member.kind !== 'method' || member.computed === true) continue
    const name = (member.key.name ?? member.key.value) as string
    if (seen.has(name)) {
      repeated.add(name)
      continue
    }
    seen.add(name)
    const { typeParameters, params, returnType, start, end } = member
    Object.assign(member, {
      type: 'TSPropertySignature',
      typeAnnotation: { type: 'TSTypeAnnotation', typeAnnotation: { type: 'TSFunctionType', typeParameters, params: withoutThis(params), returnType, start, end }, start, end },
    })
  }
  for (const name of repeated) {
    warnings.push(`\`${name}(…)\` is declared more than once in one type. Native code has one signature for a function: the first one is used. Declare it once, with parameters that fit every call.`)
  }
}

/** Turns the methods in the props types of `program` into function properties, in place. Returns warnings. */
export function desugarMethodProps(program: AnyNode): string[] {
  const warnings: string[] = []
  for (const type of propsTypes(program.body as AnyNode[])) for (const members of memberLists(type)) toProperties(members, warnings)

  return warnings
}
