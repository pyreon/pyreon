import { updatedValue, updateWarning, type ExprIR, type ModuleReceiverLowering, type ModuleReceiverSite, type EmitContext } from '@pyreon/native-compiler/plugin-api'
import { fieldType, valueText } from './declared-value'
import { memberOf, storeOf } from './types'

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
    const method = memberOf(store.methods, field.property)
    if (method !== undefined) return `${member(method.name)}(${expr.args.map((arg, i) => ctx.argument(arg, method.params[i]?.type)).join(', ')})`
    if (expr.args.length === 0 && field.object.kind === 'member' && field.object.object.kind === 'call' && field.object.object.args.length === 0) return member(field.property)
    return undefined
  }
  if (expr.callee.kind !== 'member') return undefined
  const target = fieldOf(expr.callee.object, store.hookName)
  if (target === undefined) return undefined
  const signal = memberOf(store.fields, target.property)
  const type = signal === undefined ? ({ kind: 'unknown' } as const) : fieldType(signal, ctx)
  const written = (value: ExprIR): string => `${member(target.property)} = ${type.kind === 'unknown' ? ctx.expr(value) : valueText(value, type, ctx)}`
  if (expr.callee.property === 'set') return expr.args[0] === undefined ? `${member(target.property)} = 0` : written(expr.args[0])
  if (expr.callee.property !== 'update' || expr.args.length !== 1) return undefined
  const value = updatedValue(expr.args[0]!, { kind: 'call', callee: target, args: [] }, type)
  if (value !== undefined) return written(value)
  ctx.warn(updateWarning(ctx.target))
  return undefined
}
export const storeReceivers: ModuleReceiverLowering = { swift: emitReceiver, kotlin: emitReceiver }
