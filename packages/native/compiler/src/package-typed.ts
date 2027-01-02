// `export const COLUMNS: TableColumn<Row>[]`: a declaration with a type of a package that has no native form.
//
// The package reads such a value when the app is built (written-values.ts), also from another file. No native code could
// hold it, so its file leaves it out when nothing else there reads it, and a file that reads it anywhere but in the
// options of the package is refused there (refusals.ts).

import { readsTopLevel } from './named-callbacks'
import { authorsNames } from './own-names'
import type { ParseResult, Refusal, TypeIR } from './types'

type Declared = ParseResult['moduleDecls'][number] | ParseResult['helperFns'][number]

const typesOf = (d: Declared): readonly TypeIR[] => ('params' in d ? [...d.params.map((p) => p.type), d.returnType] : [d.type])

/** The first type in `root` that `isForeign`. */
export function foreignIn(root: unknown, isForeign: (type: TypeIR) => boolean): string | undefined {
  if (root === null || typeof root !== 'object') return undefined
  const type = root as TypeIR
  if (type.kind === 'typeRef' && isForeign(type)) return type.name
  for (const child of Object.values(root)) {
    const found = foreignIn(child, isForeign)
    if (found !== undefined) return found
  }

  return undefined
}

/** The refusals of the declarations of a file that only the options of a package can read. */
export function packageTypedRefusals(
  { components, moduleItems, moduleDecls, helperFns }: Pick<ParseResult, 'components' | 'moduleItems' | 'moduleDecls' | 'helperFns'>,
  isForeign: (type: TypeIR) => boolean,
): readonly Refusal[] {
  const all: readonly Declared[] = [...moduleDecls, ...helperFns]
  const typed = new Map(all.flatMap((d) => {
    const type = foreignIn(typesOf(d), isForeign)

    return type === undefined ? [] : [[d, type] as const]
  }))
  for (let isDone = false; !isDone; ) {
    const staying = [components, moduleItems, all.filter((d) => !typed.has(d))]
    const read = [...typed.keys()].filter((d) => readsTopLevel(staying, authorsNames(d.name)))
    for (const d of read) typed.delete(d)
    isDone = read.length === 0
  }

  return [...typed].map(([{ name }, type]) => ({
    names: [name],
    isQuiet: true,
    message: `\`${name}\` is read here, and its type \`${type}\` is one of a package that has no native form:`,
    reasons: ['iOS and Android read such a value in the options of its package only, when the app is built. Give other places a value with a type of your own.'],
  }))
}
