// `export const { currency, taxRate } = settings` at the top level of a file declares two constants. It is read as the two
// declarations it stands for, so each of them is one for every later step: for the reads in this file, and for a file that
// imports one of the names.
//
// A shape that cannot be written so (a default value, an object rest, a computed key) is left as it is, and `parse.ts`
// refuses a read of its names.
import type { Declared } from './json-imports'
import { parseModule } from './module-language'
import { destructureBindings, type DestructureStep } from './parse'
import { applyEdits, type Edit } from './source-trace'

// oxlint-disable-next-line typescript/no-explicit-any -- a parser node
type Node = any

/** `source`, with each pattern of a top-level declaration written as one declaration per name. */
export function writeTakenNames({ source, made }: Declared, filename: string | undefined): Declared {
  // `… } = settings`, `… ]: Pair = pair()`
  if (!/[}\]]\s*(?::|=[^=>])/.test(source)) return { source, made }
  const names = new Set(made)
  const edits: Edit[] = []
  let count = 0
  for (const stmt of parseModule(filename ?? 'input.tsx', source).program.body as Node[]) {
    const declaration = stmt.type === 'ExportNamedDeclaration' ? stmt.declaration : stmt
    if (declaration?.type !== 'VariableDeclaration') continue
    for (const declarator of declaration.declarations as Node[]) {
      const bindings = declarator.id.type === 'Identifier' || !declarator.init ? undefined : destructureBindings(declarator.id)
      if (bindings === undefined) continue
      const { id, init } = declarator
      // The value of a call is computed once, as the pattern does.
      const whole = init.type === 'Identifier' ? undefined : `pyreonTaken${count++}`
      const type = id.typeAnnotation?.typeAnnotation
      const annotation = type ? `: ${source.slice(type.start, type.end)}` : ''
      const parts = [...bindings].map(([name, path]) => `${name} = ${whole ?? init.name}${path.map(read).join('')}`)
      if (whole !== undefined) parts.unshift(`${whole}${annotation} = ${source.slice(init.start, init.end)}`)
      for (const name of [...bindings.keys(), ...(whole === undefined ? [] : [whole])]) names.add(name)
      edits.push({ start: declarator.start, end: declarator.end, text: parts.join(', ') })
    }
  }

  return { source: edits.length === 0 ? source : applyEdits(source, edits), made: names }
}

function read(step: DestructureStep): string {
  if ('field' in step) return /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(step.field) ? `.${step.field}` : `[${JSON.stringify(step.field)}]`

  return 'index' in step ? `[${step.index}]` : `.slice(${step.sliceFrom})`
}
