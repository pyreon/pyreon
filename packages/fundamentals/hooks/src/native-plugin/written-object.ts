// An object that an app passes to a hook, read at build time: `{ … }` in the call, or a constant of the file that holds one.
// iOS and Android need to know what is in it, so every reader takes the properties from here and none can skip a spread.

import type { CallRecognizer } from '@pyreon/native-compiler/plugin-api'

type RecognizerCtx = Parameters<CallRecognizer>[1]
type AstNode = Parameters<RecognizerCtx['expr']>[0]

/** `node`, or what the constant holds that `node` names, with each name in it as it is meant where the constant is written. */
export const writtenValue = (node: unknown, ctx: RecognizerCtx): AstNode | undefined => ctx.unwrap(ctx.constantValue(ctx.unwrap(node as AstNode | undefined)))

const isUndefined = (node: AstNode): boolean => node.type === 'Identifier' && node.name === 'undefined'

/** `writtenValue` of something that can be left out. A written `undefined` was not passed, as on the web. */
export function passedValue(node: unknown, ctx: RecognizerCtx): AstNode | undefined {
  const value = writtenValue(node, ctx)

  return value !== undefined && isUndefined(value) ? undefined : value
}

/**
 * The properties of an object literal, as JavaScript puts it together: a spread of a constant object of the file stands for
 * its properties, a constant in `[…]` for a name, and of two with the same name the later one counts. Any other spread
 * stops the build: the app would do something else than its author wrote. `where` and `what` name the call and the thing
 * that is hidden (`option`, `header`).
 */
export function writtenProperties(object: AstNode, where: string, what: string, ctx: RecognizerCtx): AstNode[] {
  const properties = new Map<unknown, AstNode>()
  for (const prop of (object.properties ?? []) as AstNode[]) {
    for (const own of prop.type === 'SpreadElement' ? spreadProperties(prop, where, what, ctx) : [named(prop, ctx)]) properties.set(ctx.propKey(own) ?? own, own)
  }

  return [...properties.values()]
}

/** `{ [NAME]: … }` under the name that the constant holds. A name that is only known later stays as it is. */
function named(prop: AstNode, ctx: RecognizerCtx): AstNode {
  if (!ctx.hasDynamicKey(prop)) return prop
  const known = { ...prop, key: writtenValue(prop.key, ctx) }

  return ctx.hasDynamicKey(known) ? prop : known
}

/** `node` with every object in it, or in the list it is, written out: no spread is left, and no constant to look up. */
export function writtenOut(node: AstNode, where: string, what: string, ctx: RecognizerCtx): AstNode {
  const written = writtenValue(node, ctx) ?? node
  if (written.type === 'ArrayExpression') {
    return { ...written, elements: (written.elements as (AstNode | null)[]).map((one) => (one === null || one.type === 'SpreadElement' ? one : writtenOut(one, where, what, ctx))) }
  }

  return written.type === 'ObjectExpression' ? { ...written, properties: writtenProperties(written, where, what, ctx) } : written
}

function spreadProperties(spread: AstNode, where: string, what: string, ctx: RecognizerCtx): AstNode[] {
  const value = writtenValue(spread.argument, ctx)
  if (value?.type === 'ObjectExpression') return writtenProperties(value, where, what, ctx)

  return ctx.fail(`${where}: write each ${what} by name. A spread can only be a constant object of this file: iOS and Android must know at build time what it holds.`)
}
