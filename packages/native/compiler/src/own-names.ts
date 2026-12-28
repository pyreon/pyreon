/**
 * A name of the app that is also the name of an export of the framework: a prop `effect`, a constant `signal`, a
 * function `announce`. The compiler and its plugins know an export by its name, so while a file is compiled its own one is
 * `effect__pyOwn` (`canonical-names.ts`): the two never have one spelling, whatever the scope. A property key, a member
 * and a type stay as they are.
 *
 * What the compiler writes has the author's name again: the code, a message, the tag of a file, and the parse of a file
 * that another one reads.
 */
import type { ImportedDeclarations } from './module-index'
import type { ExtModuleItem } from './types'
import { escapeRegExp } from './verbatim-call-warning'

const OWN = '__pyOwn'

/** What the compiled file calls the app's own `name`. */
export const ownName = (name: string): string => `${name}${OWN}`

/** `text`, or a single name, as the author has it. */
export const authorsNames = (text: string): string => text.replaceAll(OWN, '')

/** Messages about the text of a file, which name what the app declares: each of `own` in them is an own name. */
export function messagesInOwnNames(messages: readonly string[], own: ReadonlySet<string> | undefined): string[] {
  if (own === undefined || own.size === 0) return [...messages]
  const name = new RegExp(`(?<![\\w$])(?:${[...own].map(escapeRegExp).join('|')})(?![\\w$])`, 'g')

  return messages.map((message) => message.replace(name, ownName))
}

/**
 * Give everything in `value` the author's names, in place. With `names`, only these: what a store declares under them is
 * read by its key from outside.
 */
export function restoreAuthorsNames<T>(value: T, names?: ReadonlySet<string>): T {
  const seen = new Set<object>()
  const restored = (text: string): string => (text.includes(OWN) && (names === undefined || names.has(text)) ? authorsNames(text) : text)
  const visit = (node: unknown): unknown => {
    if (typeof node === 'string') return restored(node)
    if (node === null || typeof node !== 'object' || seen.has(node)) return node
    seen.add(node)
    if (node instanceof Map) {
      const entries = [...node]
      node.clear()
      for (const [key, one] of entries) node.set(visit(key), visit(one))
    } else if (node instanceof Set) {
      const members = [...node]
      node.clear()
      for (const one of members) node.add(visit(one))
    } else {
      const fields = node as Record<string, unknown>
      for (const key of Object.keys(fields)) {
        const one = fields[key]
        const now = visit(one)
        if (now !== one) fields[key] = now
      }
    }

    return node
  }

  return visit(value) as T
}

/** What `imported` binds, under the names that a file with the own names `own` has for it. */
export function inOwnNames(imported: ImportedDeclarations, own: ReadonlySet<string> | undefined): ImportedDeclarations {
  if (own === undefined || own.size === 0) return imported
  const inFile = (name: string): string => (own.has(name) ? ownName(name) : name)
  const inMessage = (message: string): string => messagesInOwnNames([message], own)[0]!
  const named = <T extends { name: string }>(list: readonly T[]): T[] => list.map((one) => (own.has(one.name) ? { ...one, name: ownName(one.name) } : one))

  return {
    ...imported,
    components: named(imported.components),
    moduleDecls: named(imported.moduleDecls),
    helperFns: named(imported.helperFns),
    moduleItems: itemsInOwnNames(imported.moduleItems, own),
    names: new Set([...imported.names].map(inFile)),
    bindings: new Map(
      [...imported.bindings].map(([name, binding]) => [inFile(name), { ...binding, unreachable: binding.unreachable && inMessage(binding.unreachable) }]),
    ),
    warnings: imported.warnings.map(inMessage),
  }
}

/** The items of other files under the names that a file with the own names `own` has for them. */
export const itemsInOwnNames = (items: readonly ExtModuleItem[], own: ReadonlySet<string>): ExtModuleItem[] =>
  items.map((item) => {
    if (!own.has(item.name)) return item
    const name = ownName(item.name)

    // A payload says the item's name too (`hookName`).
    return { ...item, name, payload: Object.fromEntries(Object.entries(item.payload).map(([key, value]) => [key, value === item.name ? name : value])) }
  })
