// A value that travels as JSON (stored, fetched, parsed, stringified) and whose type holds a function, or a value that has
// no single type (`string | number`).
//
// JSON has no functions: the web leaves the field out when it writes and has no field when it reads. Natively either type
// is not `Codable` / `@Serializable`, so Swift refuses the generated code, and Kotlin builds it and throws a
// `SerializationException` when it runs. Neither says which type or field is the cause, so the compiler does.

import { anyPathIn, functionPathIn } from './infer-type'
import type { DeclIR, StructIR, TypeIR } from './types'

/** The type's name as the source wrote it, when it has one. */
function nameOf(type: TypeIR): string | undefined {
  if (type.kind === 'typeRef') return type.name
  if (type.kind === 'array') return nameOf(type.element)
  if (type.kind === 'map') return nameOf(type.value)
  if (type.kind === 'union') return type.branches.map(nameOf).find((n) => n !== undefined)

  return undefined
}

/** The warning for a declared type that holds a value with no single type, as JSON. */
function anyInJsonWarning(use: string, type: TypeIR, structs: readonly StructIR[]): string | undefined {
  const name = nameOf(type)
  const path = name === undefined ? undefined : anyPathIn({ kind: 'typeRef', name, args: [] }, structs)
  if (path === undefined) return undefined

  return `${use} carries \`${name}\` as JSON, and its \`${path}\` has no single type. iOS does not build, and Android fails when the line runs. Give the field one type.`
}

/** The warning for a type `use` carries as JSON, or `undefined` when a codec can be derived for it. */
export function functionInJsonWarning(use: string, type: TypeIR, structs: readonly StructIR[]): string | undefined {
  const path = functionPathIn(type, structs)
  if (path === undefined) return anyInJsonWarning(use, type, structs)
  const name = nameOf(type)
  const held = path === '' ? 'a function' : name === undefined ? `a type that holds a function (\`${path}\`)` : `\`${name}\`, which holds a function (\`${path}\`),`

  return (
    `${use} carries ${held} as JSON. JSON has no functions: the web drops the field, iOS does not build, and Android ` +
    'fails when the line runs. Give the data a type of its own without the function, and add the function where the ' +
    'data is used.'
  )
}

/** Name every type a file reads or keeps as JSON that holds a function: a request's or a `JSON.parse`'s target, and a stored signal. */
export function warnFunctionsInJson(
  input: {
    readonly decoded: readonly TypeIR[]
    readonly components: readonly { readonly decls: readonly DeclIR[] }[]
    readonly structs: readonly StructIR[]
  },
  warnings: string[],
): void {
  const add = (use: string, type: TypeIR): void => {
    const warning = functionInJsonWarning(use, type, input.structs)
    if (warning !== undefined && !warnings.includes(warning)) warnings.push(warning)
  }
  for (const type of input.decoded) add('A native JSON decode (a fetch, query, mutation, stream or `JSON.parse`)', type)
  for (const { decls } of input.components) {
    for (const d of decls) if (d.kind === 'signal' && d.storageKey !== undefined) add(`The stored signal \`${d.name}\``, d.type)
  }
}
