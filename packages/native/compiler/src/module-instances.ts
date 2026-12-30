// The top-level declarations of a file that are no constants: an instance the whole app shares (`shared-declaration.ts`),
// and a pattern that has no native form.
import { activeRegistries } from './active-registries'
import { unwrapTypeLayers } from './plugin-ast'
import { namesBoundBy } from './request-scope'
import { writtenName } from './source-trace'
import type { DeclIR, ExtModuleItem, Refusal } from './types'

// oxlint-disable-next-line typescript/no-explicit-any -- a parser node
type Node = any

/** What the parse of the file has so far. */
interface FileParse {
  readonly source: string
  readonly warnings: string[]
  readonly refusals: Refusal[]
  readonly moduleItems: ExtModuleItem[]
}

/** Take `declarator` when it makes a shared instance. `declare` reads the call as it does in a component. */
export function takeSharedInstance(declarator: Node, file: FileParse, declare: (declarator: Node) => DeclIR | null): boolean {
  const call = unwrapTypeLayers(declarator.init)
  if (call?.type !== 'CallExpression' || !activeRegistries().scan.sharedCalls.has(call.callee.name)) return false
  const { name, start } = declarator.id
  const [reported, written] = [file.warnings.length, writtenName(file.source, start, name)]
  const decl = declare({ ...declarator, init: call })
  const reasons = file.warnings.splice(reported).map((warning) => warning.replaceAll(`\`${name}\``, `\`${written}\``))
  file.warnings.push(...reasons)
  if (decl?.kind === 'ext') file.moduleItems.push({ plugin: decl.plugin, type: decl.type, name, payload: decl.payload as ExtModuleItem['payload'] })
  else file.refusals.push({ names: [name], message: `\`${written}\` is read here, and nothing declares it natively, because the build cannot read what \`${call.callee.name}\` is given:`, reasons })

  return true
}

/** The names of a pattern that is still one (`taken-apart.ts`) are refused where native code reads them. */
export function refuseTakenNames({ id, init }: Node, file: FileParse): void {
  if (!init) return
  for (const name of namesBoundBy(id)) {
    file.refusals.push({
      names: [name],
      message: `\`${name}\` is read here, and nothing declares it natively. Its declaration \`const ${file.source.slice(id.start, id.end)} = …\` has a default value, an object rest or a computed key, which native code has no form for. Declare it by itself, \`const ${name} = … .${name}\`.`,
      reasons: [],
    })
  }
}
