/**
 * A name of the app that is also the name of an export of the framework, or of a function of the native runtimes: a
 * constant `signal`, a parameter `effect`, a function `compact`. The compiler and its plugins know an export by its name,
 * so while a file is compiled its own one is `signal__pyOwn` (`canonical-names.ts`): the two never have one spelling,
 * whatever the scope. A property key, a member and a type stay as they are.
 *
 * What the compiler writes has the author's name again: the code, a message, the tag of a file, and the parse of a file
 * that another one reads. Only a name that a native runtime declares, or that is a function of the platform (`max`,
 * `listOf`), is another one in native code (`runtime-names.ts`): an app's `compact` is `compact_` there, in every scope and
 * file, because the code calls the runtime's `compact` wherever it needs it, and the files of an app share one module. A
 * prop, a key of a store and a type have the author's name there as well. What a prop or a key then hides, and what happens
 * to it, is `hidden-functions.ts`.
 */
import type { ImportedDeclarations } from './module-index'
import { RUNTIME_NAMES } from './runtime-names'
import type { ExtModuleItem } from './types'
import { escapeRegExp } from './verbatim-call-warning'

const OWN = '__pyOwn'
/** The end of a name that is another one in native code: one underscore more there for each of its first part. */
const STEP = '__apart'
const APART = `${STEP}${OWN}`
const MARKS = new RegExp(`((?:${STEP})*)${OWN}`, 'g')

/** Whether native code cannot have `name` for something of the app. `compact_` is what it has for an own `compact`, so that one steps aside too. */
export function isRuntimeName(name: string): boolean {
  let end = name.length
  while (name[end - 1] === '_') end--

  return RUNTIME_NAMES.has(name.slice(0, end))
}

/** What the compiled file calls the app's own `name`. A type and a key of a store have the author's name in native code (`isPlain`). */
export const ownName = (name: string, isPlain = false): string => `${name}${isRuntimeName(name) && !isPlain ? APART : OWN}`

/** What the compiled file calls an own `name` that has `times` underscores more in native code: a prop of the component has it already (`state-beside-prop.ts`). */
export const steppedAside = (name: string, times: number): string => `${authorsNames(name)}${STEP.repeat(times)}${OWN}`

/** `text`, or a single name, as the author has it. */
export const authorsNames = (text: string): string => (text.includes(OWN) ? text.replace(MARKS, '') : text)

/** The emitted `code`, or a single name, with the names that native code has for what the app declares. */
export const nativeNames = (code: string): string => (code.includes(OWN) ? code.replace(MARKS, (_, steps: string) => '_'.repeat(steps.length / STEP.length)) : code)

/** What the compiled file can call a binding that native code writes as it writes the key `key` (`props.signal`). */
export const spellingsOf = (key: string): readonly string[] => [...new Set([key, nativeNames(key), nativeNames(key) + OWN])]

/** Messages about the text of a file, which name what the app declares: each of `own` in them is an own name. */
export function messagesInOwnNames(messages: readonly string[], own: ReadonlySet<string> | undefined): string[] {
  if (own === undefined || own.size === 0) return [...messages]
  const name = new RegExp(`(?<![\\w$])(?:${[...own].map(escapeRegExp).join('|')})(?![\\w$])`, 'g')

  return messages.map((message) => message.replace(name, (one) => ownName(one)))
}

/** Give everything in `value` the author's names, in place. */
export function restoreAuthorsNames<T>(value: T): T {
  const seen = new Set<object>()
  const visit = (node: unknown): unknown => {
    if (typeof node === 'string') return authorsNames(node)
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

/**
 * The items of other files under the names that a file with the own names `own` has for them. In a payload only the item's
 * own name changes: every other name in it belongs to the file that declares the item, and that file writes the code for
 * it. An item type whose expressions the importing file writes has to give them the names of that file itself.
 */
export const itemsInOwnNames = (items: readonly ExtModuleItem[], own: ReadonlySet<string>): ExtModuleItem[] =>
  items.map((item) => {
    if (!own.has(item.name)) return item
    const name = ownName(item.name)

    // A payload says the item's name too (`hookName`).
    return { ...item, name, payload: Object.fromEntries(Object.entries(item.payload).map(([key, value]) => [key, value === item.name ? name : value])) }
  })
