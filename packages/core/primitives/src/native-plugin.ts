/** Package-owned FFI lowering. Runtime imports never load this tooling entry. */
import type {
  AstNode,
  CallRecognizer,
  CompilerModule,
  CompilerPlugin,
  ExtDecl,
  ExtPayload,
  ModuleScan,
  ParseContext,
  StructIR,
  TypeIR,
} from '@pyreon/native-compiler/plugin-api'

// What the members of a native module return: read from the type argument of `useNativeModule<T>('Cleaner')`, so that the
// compiler knows the type of `cleaner.clean(raw())`. Without it Swift writes `Any` for a computed of it, which nothing can be
// compared with.
//
// `T` can be written in the call, or be a type of the same file; of a type from another file, only the name is known here. A
// result has no type where the class of the app could return more than one: an object written in place (its native type has a
// generated name), a named union (`'low' | 'high'`: a `String`, or the generated enum), a function, a type parameter.

/** An AST node with the parts that are read here. */
type Node = AstNode & { readonly [key: string]: unknown }

/** The types of the members of one native module. */
interface MemberTypes {
  /** By method: the type of its result (of the awaited one, for a `Promise`). */
  readonly returns: Map<string, TypeIR>
  /** By property: its type. */
  readonly fields: Map<string, TypeIR>
}

/** Where a declaration carries them: beside its payload, whose text gives the generated types of the file their names. */
const TYPES = Symbol('pyreon.native-module-types')
const typesOf = (decl: ExtDecl): MemberTypes | undefined => (decl.payload as { readonly [TYPES]?: MemberTypes })[TYPES]

interface FileTypes {
  /** The type argument of each `useNativeModule<T>(name)` of the file, by the place of `name`. */
  readonly arguments: Map<unknown, Node>
  /** The `interface`s and `type`s at the top of the file. */
  readonly declared: Map<string, Node>
}

const KEY = '@pyreon/primitives:native-module-types'

const fileTypes = (ctx: Pick<ModuleScan, 'fileState'>): FileTypes =>
  ctx.fileState<FileTypes>(KEY, () => ({ arguments: new Map(), declared: new Map() }))

const isNode = (value: unknown): value is Node => value !== null && typeof value === 'object' && typeof (value as Node).type === 'string'
const nodes = (value: unknown): Node[] => (Array.isArray(value) ? value.filter(isNode) : [])
const nameOf = (node: unknown): string | undefined => (isNode(node) && typeof node.name === 'string' ? node.name : undefined)

/** Before the file is parsed: the type arguments of its native modules, and its own types. */
function scanNativeModules(scan: ModuleScan): void {
  if (!scan.source.includes('useNativeModule')) return
  const types = fileTypes(scan)
  for (const top of scan.body as readonly Node[]) {
    const declaration = top.type === 'ExportNamedDeclaration' && isNode(top.declaration) ? top.declaration : top
    const name = nameOf(declaration.id)
    if (name !== undefined && (declaration.type === 'TSInterfaceDeclaration' || declaration.type === 'TSTypeAliasDeclaration')) types.declared.set(name, declaration)
  }
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) for (const one of value) visit(one)
    if (!isNode(value)) return
    if (value.type === 'CallExpression' && isNode(value.callee) && scan.isImportedReference(value.callee, '@pyreon/primitives', 'useNativeModule')) {
      const [argument] = nodes((value.typeArguments as Node | undefined)?.params)
      if (argument !== undefined) types.arguments.set(nodes(value.arguments)[0]?.start, argument)
    }
    for (const key of Object.keys(value)) if (key !== 'parent') visit(value[key])
  }
  visit(scan.body)
}

/** The members of an object type: written out, of an `interface` with what it extends, of an intersection. */
function membersOf(type: Node, types: FileTypes, inside: readonly Node[] = []): Node[] {
  if (inside.includes(type)) return []
  const deeper = (one: Node): Node[] => membersOf(one, types, [...inside, type])
  const named = (name: unknown): Node[] => {
    const declared = types.declared.get(nameOf(name) ?? '')

    return declared === undefined || declared.typeParameters ? [] : deeper(declared)
  }
  if (type.type === 'TSTypeLiteral') return nodes(type.members)
  if (type.type === 'TSParenthesizedType' || type.type === 'TSTypeAliasDeclaration') return isNode(type.typeAnnotation) ? deeper(type.typeAnnotation) : []
  if (type.type === 'TSIntersectionType') return nodes(type.types).flatMap(deeper)
  if (type.type === 'TSTypeReference') return named(type.typeName)
  if (type.type !== 'TSInterfaceDeclaration') return []

  return [...nodes(type.extends).flatMap((parent) => named(parent.expression)), ...nodes((type.body as Node | undefined)?.body)]
}

/** The type after the `:` or `=>` of a member, without the annotation node around it. */
const annotated = (node: unknown): Node | undefined => {
  const inner = isNode(node) ? node.typeAnnotation : undefined

  return isNode(inner) ? inner : undefined
}

/** `type` when the app's native class can have it under this name, else `undefined`. */
function nameable(type: TypeIR, types: FileTypes): TypeIR | undefined {
  switch (type.kind) {
    case 'string':
    case 'number':
    case 'boolean':
      return type
    case 'array':
    case 'set':
      return nameable(type.element, types) && type
    case 'map':
      return nameable(type.key, types) && nameable(type.value, types) && type
    case 'union': {
      const values = type.branches.filter((branch) => branch.kind !== 'null' && branch.kind !== 'undefined')

      return values.length === 1 && nameable(values[0]!, types) ? type : undefined
    }
    case 'typeRef':
      if (type.name === 'Promise') return type.args[0] && nameable(type.args[0], types)
      if (type.name === 'Double' || type.name === 'Int') return type

      return type.args.length === 0 && isObject(types.declared.get(type.name)) ? type : undefined
    default:
      return undefined
  }
}

/** An `interface`, or a `type` of an object: the file's output has one under its name. */
const isObject = (declared: Node | undefined): boolean => declared?.type === 'TSInterfaceDeclaration' || annotated(declared)?.type === 'TSTypeLiteral'

/** The member types of the native module that the call of `ctx` names. */
function memberTypes(ctx: ParseContext): MemberTypes {
  const types = fileTypes(ctx)
  const argument = types.arguments.get(ctx.args[0]?.start)
  const returns = new Map<string, TypeIR>()
  const fields = new Map<string, TypeIR>()
  for (const member of argument === undefined ? [] : membersOf(argument, types)) {
    const name = ctx.propKey({ ...member, type: 'Property' })
    if (name === undefined) continue
    const declared = member.type === 'TSPropertySignature' ? annotated(member.typeAnnotation) : undefined
    const isMethod = member.type === 'TSMethodSignature' && member.kind === 'method'
    const result = annotated(isMethod ? member.returnType : declared?.type === 'TSFunctionType' ? declared.returnType : undefined)
    // The last declaration of a name counts, also when it has no type here: an overload, a member written again.
    returns.delete(name)
    fields.delete(name)
    if (member.optional === true) continue
    const type = nameable(typeOf(result ?? declared, ctx), types)
    if (type !== undefined) (result === undefined ? fields : returns).set(name, type)
  }

  return { returns, fields }
}

/** The compiler's reading of a written type. */
const typeOf = (node: Node | undefined, ctx: ParseContext): TypeIR =>
  node === undefined ? { kind: 'unknown' } : ctx.typeArgOf({ type: 'CallExpression', typeArguments: { params: [node] } })

export const recognizeNativeModule: CallRecognizer = (_call, ctx) => {
  const name = ctx.declName
  const arg = ctx.args[0] as (AstNode & { value?: unknown }) | undefined
  const moduleName =
    arg?.type === 'Literal' || arg?.type === 'StringLiteral' ? (arg.value as unknown) : undefined
  if (typeof moduleName !== 'string' || moduleName.length === 0) {
    ctx.report(
      `useNativeModule \`${name}\`: the module name must be a non-empty STRING LITERAL at the call site (e.g. useNativeModule<T>('Bluetooth')) — it is emitted verbatim as the Swift/Kotlin class name and PMTC resolves one file at a time, so an imported or computed name has no value here. Declaration skipped on native.`,
    )
    return null
  }
  // Emitted verbatim as a native TYPE name, so it must be a plain
  // identifier. Rejecting anything else keeps arbitrary text out of the
  // generated Swift/Kotlin (a name like `Foo(); evil()` would otherwise
  // be spliced straight into the output).
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(moduleName)) {
    ctx.report(
      `useNativeModule \`${name}\`: module name "${moduleName}" is not a valid identifier — it is emitted directly as a Swift/Kotlin class name, so it must match /^[A-Za-z_][A-Za-z0-9_]*$/. Declaration skipped on native.`,
    )
    return null
  }
  return { type: 'native-module', payload: { moduleName, [TYPES]: memberTypes(ctx) } as ExtPayload }
}
/**
 * `SelectOption` — the `<Select options>` element type — as the runtimes
 * declare it (`PyreonSelectOption`, aliased `SelectOption`, in
 * runtime-swift / runtime-kotlin). EXTERNAL: it types object literals and
 * annotations in a file that imports it (`signal<SelectOption[]>([{ value,
 * label }])` constructs `SelectOption(value:label:)`), and is never declared in
 * the emit — the runtime already has it. Mirrors `types/input.ts`.
 */
export const SELECT_OPTION_STRUCT: StructIR = {
  name: 'SelectOption',
  fields: [
    { name: 'value', type: { kind: 'string' } },
    { name: 'label', type: { kind: 'string' } },
    { name: 'disabled', type: { kind: 'union', branches: [{ kind: 'boolean' }, { kind: 'undefined' }] } },
  ],
  external: true,
}

export const primitivesPlugin: CompilerPlugin = {
  name: '@pyreon/primitives',
  apiVersion: 2,
  modules: ['@pyreon/primitives'],
  scanModule: scanNativeModules,
  calls: { useNativeModule: recognizeNativeModule },
  runtimeTypes: Object.freeze(['SelectOption']),
  prepareIR(module: CompilerModule) {
    // Only for a file that imports the type, and never over a local declaration
    // of the same name (that one is the file's own, and is emitted as such).
    let imported = false
    for (const [local, i] of module.typeImports ?? []) {
      if (i.source !== '@pyreon/primitives' || i.imported !== 'SelectOption') continue
      if (local === 'SelectOption') imported = true
      else
        module.warnings.push(
          `\`import type { SelectOption as ${local} }\`: the native runtimes name the type \`SelectOption\`, so a RENAMED import emits \`${local}\`, which exists on neither iOS nor Android. Import it as \`SelectOption\`.`,
        )
    }
    if (!imported || module.structs.some((s) => s.name === 'SelectOption')) return
    module.structs = [...module.structs, SELECT_OPTION_STRUCT]
  },
  decls: {
    'native-module': {
      legacyKind: 'native-module',
      typing: {
        methodReturn: (decl, method) => typesOf(decl)?.returns.get(method),
        member: (decl, property) => typesOf(decl)?.fields.get(property),
      },
      swift: (decl, ctx) =>
        `@State private var ${ctx.ident(decl.name)} = ${decl.payload.moduleName}()`,
      kotlin: (decl, ctx) => {
        const id = ctx.ident(decl.name)
        return [
          `val ${id}Ctx = LocalContext.current`,
          `val ${id} = remember { ${decl.payload.moduleName}(${id}Ctx) }`,
        ].join('\n  ')
      },
    },
  },
}
export default primitivesPlugin
