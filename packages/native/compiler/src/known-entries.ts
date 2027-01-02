// What a plugin's configuration holds when the app is built (`createI18n({ messages: { en, cs } })`): written in the call,
// or as constants of the file and of the files it imports.
import type { ParseContext } from './call-lowering'
import { staticPropKey } from './plugin-ast'

// oxlint-disable-next-line typescript/no-explicit-any -- a parser node
type Node = any

/** The value of `node` when the app is built: itself, or that of the constant it names. */
export const knownValue = (node: Node | undefined, ctx: ParseContext): Node | undefined => ctx.unwrap(ctx.resolveStatic(ctx.unwrap(node)))

/**
 * The values of an object literal by key; a later entry takes the place of an earlier one. An entry that is not known
 * when the app is built is left out and reported: `where` names the object, `lost` says what that means.
 */
export function knownEntries(object: Node, { where, lost }: { readonly where: string; readonly lost: string }, ctx: ParseContext): Map<string, Node> {
  const entries = new Map<string, Node>()
  for (const property of (object.properties as Node[] | undefined) ?? []) {
    if (property.type !== 'Property' && property.type !== 'ObjectProperty') {
      const spread = knownValue(property.argument, ctx)
      if (spread?.type === 'ObjectExpression') for (const [key, value] of knownEntries(spread, { where, lost }, ctx)) entries.set(key, value)
      else ctx.report(`${where} contains a spread, which cannot be read at compile time — ${lost}`)
      continue
    }
    if (ctx.hasDynamicKey(property)) ctx.warnDynamicKey(property, where)
    const key = staticPropKey(property)
    if (key) entries.set(key, property.value)
  }

  return entries
}
