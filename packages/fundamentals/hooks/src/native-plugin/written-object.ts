// An object that an app passes to a hook, read at build time: `{ … }` in the call, or a constant of the file that holds one.
// iOS and Android need to know what is in it, so every reader takes the properties from here and none can skip a spread.

import type { CallRecognizer } from '@pyreon/native-compiler/plugin-api'

type RecognizerCtx = Parameters<CallRecognizer>[1]
type AstNode = Parameters<RecognizerCtx['expr']>[0]

/** `node`, or what the constant of the file holds that `node` names. */
export const writtenValue = (node: unknown, ctx: RecognizerCtx): AstNode | undefined => ctx.unwrap(ctx.resolveStatic(ctx.unwrap(node as AstNode | undefined)))

/**
 * The properties of an object literal, as JavaScript puts it together: a spread of a constant object of the file stands for
 * its properties, and of two with the same name the later one counts. Any other spread stops the build: the app would do
 * something else than its author wrote. `where` and `what` name the call and the thing that is hidden (`option`, `header`).
 */
export function writtenProperties(object: AstNode, where: string, what: string, ctx: RecognizerCtx): AstNode[] {
  const properties = new Map<unknown, AstNode>()
  for (const prop of (object.properties ?? []) as AstNode[]) {
    for (const own of prop.type === 'SpreadElement' ? spreadProperties(prop, where, what, ctx) : [prop]) properties.set(ctx.propKey(own) ?? own, own)
  }

  return [...properties.values()]
}

function spreadProperties(spread: AstNode, where: string, what: string, ctx: RecognizerCtx): AstNode[] {
  const value = writtenValue(spread.argument, ctx)
  if (value?.type === 'ObjectExpression') return writtenProperties(value, where, what, ctx)

  return ctx.fail(`${where}: write each ${what} by name. A spread can only be a constant object of this file: iOS and Android must know at build time what it holds.`)
}
