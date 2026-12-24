import { updatedValue, updateWarning, type ExprIR, type ModuleReceiverLowering, type ModuleReceiverSite, type EmitContext } from '@pyreon/native-compiler/plugin-api'
import { storeOf } from './types'

/** `useHook().store.<member>`: a member read on the store's api. */
export function fieldOf(expr: ExprIR, hook: string): Extract<ExprIR, { kind: 'member' }> | undefined {
  if (expr.kind !== 'member' || expr.object.kind !== 'member' || expr.object.property !== 'store' ||
    expr.object.object.kind !== 'call' || expr.object.object.callee.kind !== 'identifier' ||
    expr.object.object.callee.name !== hook) return undefined
  return expr
}
function emitReceiver(site: ModuleReceiverSite, ctx: EmitContext): string | undefined {
  const store = storeOf(site.receiver)
  const root = `PyreonStore_${store.storeId}${ctx.target === 'swift' ? '.shared' : ''}`
  const member = (name: string) => `${root}.${ctx.observableIdent(name)}`
  const expr = site.expr
  if (expr.kind === 'member') {
    const field = fieldOf(expr, store.hookName)
    return field === undefined ? undefined : member(field.property)
  }
  const field = fieldOf(expr.callee, store.hookName)
  if (field !== undefined) {
    const method = store.methods?.find((candidate) => candidate.name === field.property)
    if (method !== undefined) return `${member(method.name)}(${expr.args.map((arg, i) => ctx.argument(arg, method.params[i]?.type)).join(', ')})`
    if (expr.args.length === 0 && field.object.kind === 'member' && field.object.object.kind === 'call' && field.object.object.args.length === 0) return member(field.property)
    return undefined
  }
  if (expr.callee.kind !== 'member') return undefined
  const target = fieldOf(expr.callee.object, store.hookName)
  if (target === undefined) return undefined
  if (expr.callee.property === 'set') return `${member(target.property)} = ${expr.args[0] === undefined ? '0' : ctx.expr(expr.args[0])}`
  if (expr.callee.property !== 'update' || expr.args.length !== 1) return undefined
  const type = store.fields.find((f) => f.name === target.property)?.type ?? { kind: 'unknown' }
  const value = updatedValue(expr.args[0]!, { kind: 'call', callee: target, args: [] }, type)
  if (value !== undefined) return `${member(target.property)} = ${ctx.expr(value)}`
  ctx.warn(updateWarning(ctx.target))
  return undefined
}
export const storeReceivers: ModuleReceiverLowering = { swift: emitReceiver, kotlin: emitReceiver }
