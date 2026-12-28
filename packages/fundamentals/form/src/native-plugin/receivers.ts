import type {
  DeclValueBinding,
  EmitContext,
  ExprIR,
  ReceiverLowering,
  ReceiverSite,
} from '@pyreon/native-compiler/plugin-api'

const accessor = (expr: ExprIR): ExprIR =>
  expr.kind === 'call' && expr.args.length === 0 ? expr.callee : expr
const mapRead = (site: ReceiverSite, ctx: EmitContext): string | undefined => {
  const e = site.expr
  if (e.kind !== 'member') return undefined
  const object = accessor(e.object)
  if (
    object.kind !== 'member' ||
    object.object.kind !== 'identifier' ||
    !['values', 'errors', 'touched'].includes(object.property)
  )
    return undefined
  const fallback = object.property === 'touched' ? 'false' : '""'
  const state = ctx.target === 'kotlin' ? '.value' : ''
  return `(${ctx.ident(site.receiver.name)}.${object.property}${state}[${ctx.stringLiteral(e.property)}] ${ctx.target === 'swift' ? '??' : '?:'} ${fallback})`
}
/**
 * `form.resetField('email', { keepError: true })` — the options object becomes the runtimes' labelled / named
 * booleans. Only literal `true` / `false` options lower; anything else declines (and the verbatim call fails to
 * compile rather than guessing).
 */
const resetField = (site: ReceiverSite, ctx: EmitContext): string | undefined => {
  const e = site.expr
  if (
    e.kind !== 'call' ||
    e.callee.kind !== 'member' ||
    e.callee.object.kind !== 'identifier' ||
    e.callee.property !== 'resetField' ||
    e.args.length < 1 ||
    e.args.length > 2
  ) {
    return undefined
  }

  const opts: string[] = []
  const options = e.args[1]
  if (options !== undefined) {
    if (options.kind !== 'object') return undefined
    for (const field of options.fields as readonly { name: string; value: ExprIR }[]) {
      if (!['keepError', 'keepTouched'].includes(field.name)) return undefined
      if (field.value.kind !== 'literal' || typeof field.value.value !== 'boolean') return undefined
      opts.push(`${field.name}${ctx.target === 'swift' ? ':' : ' ='} ${field.value.value}`)
    }
  }

  return `${ctx.ident(site.receiver.name)}.resetField(${[ctx.expr(e.args[0]!), ...opts].join(', ')})`
}

/** The form's flags by their web name, with the property both runtimes keep them in. */
export const FORM_FLAGS: ReadonlyMap<string, string> = new Map([['isValid', 'isValid'], ['pending', 'isSubmitting'], ['isDirty', 'isDirty']])

const flagRead = (site: ReceiverSite, ctx: EmitContext): string | undefined => {
  const e = site.expr
  const read = e.kind === 'call' && e.args.length === 0 ? e.callee : e
  const flag = read.kind === 'member' && read.object.kind === 'identifier' ? FORM_FLAGS.get(read.property) : undefined

  return flag && `${ctx.ident(site.receiver.name)}.${ctx.ident(flag)}${ctx.target === 'kotlin' && flag === 'isSubmitting' ? '.value' : ''}`
}

const formRead = (site: ReceiverSite, ctx: EmitContext): string | undefined => {
  const mapped = mapRead(site, ctx)
  if (mapped !== undefined) return mapped
  const flag = flagRead(site, ctx)
  if (flag !== undefined) return flag
  const e = site.expr
  const reset = resetField(site, ctx)
  if (reset !== undefined) return reset
  if (
    ctx.target === 'kotlin' &&
    e.kind === 'member' &&
    e.object.kind === 'identifier' &&
    ['values', 'errors', 'touched'].includes(e.property)
  )
    return `${ctx.ident(site.receiver.name)}.${e.property}.value`
  return undefined
}
const valueRead = (site: ReceiverSite, ctx: EmitContext): string | undefined => {
  const e = site.expr
  return e.kind === 'member' && e.object.kind === 'identifier'
    ? `(${ctx.ident(site.receiver.name)}[${ctx.stringLiteral(e.property)}] ${ctx.target === 'swift' ? '??' : '?:'} "")`
    : undefined
}
const arrayRead = (site: ReceiverSite, ctx: EmitContext): string | undefined => {
  const e = site.expr
  if (e.kind !== 'call' || e.callee.kind !== 'member' || e.callee.object.kind !== 'identifier')
    return undefined
  const name = ctx.ident(site.receiver.name)
  if (e.args.length === 0 && ['items', 'length'].includes(e.callee.property))
    return `${name}.${e.callee.property}`
  if (ctx.target === 'swift' && e.callee.property === 'move' && e.args.length <= 2)
    return `${name}.move(${e.args.map((arg, i) => `${i === 0 ? 'from' : 'to'}: ${ctx.expr(arg)}`).join(', ')})`
  return undefined
}

/**
 * `item.value.set(text)` / `item.value.update(fn)` — a row's own input writing its value. The native row is a value
 * type (a Swift struct, a Kotlin data class with a `val`), so the generic signal-write lowering (`item.value = text`)
 * compiled on neither target; the write goes through the array, by the row's KEY (`setValue(key:)`), never by an
 * index an earlier removal may have shifted.
 */
const rowWrite = (site: ReceiverSite, ctx: EmitContext): string | undefined => {
  const e = site.expr
  if (
    e.kind !== 'call' ||
    e.args.length !== 1 ||
    e.callee.kind !== 'member' ||
    (e.callee.property !== 'set' && e.callee.property !== 'update') ||
    e.callee.object.kind !== 'member' ||
    e.callee.object.property !== 'value' ||
    e.callee.object.object.kind !== 'identifier'
  ) {
    return undefined
  }

  const array = (site.receiver.payload as { array?: string }).array
  if (array === undefined) return undefined

  const row = ctx.ident(site.receiver.name)
  const arg = ctx.expr(e.args[0]!)
  // `update(fn)` applies `fn` to the current value: Kotlin `let` infers the lambda's parameter from the receiver, and
  // Swift infers an immediately applied closure's from its argument.
  const value =
    e.callee.property === 'set'
      ? arg
      : ctx.target === 'swift'
        ? `(${arg})(${row}.value)`
        : `${row}.value.let(${arg})`

  return ctx.target === 'swift'
    ? `${ctx.ident(array)}.setValue(key: ${row}.key, ${value})`
    : `${ctx.ident(array)}.setValue(${row}.key, ${value})`
}

const rowRead = (site: ReceiverSite, ctx: EmitContext): string | undefined => {
  const write = rowWrite(site, ctx)
  if (write !== undefined) return write

  const e = site.expr

  return e.kind === 'call' &&
    e.args.length === 0 &&
    e.callee.kind === 'member' &&
    e.callee.object.kind === 'identifier' &&
    e.callee.property === 'value'
    ? `${ctx.ident(site.receiver.name)}.value`
    : undefined
}
const both = (
  expr: (site: ReceiverSite, ctx: EmitContext) => string | undefined,
): ReceiverLowering => ({ swift: { expr }, kotlin: { expr } })
export const formReceiver = both(formRead)
export const valuesReceiver = both(valueRead)
export const arrayReceiver = both(arrayRead)
export const rowReceiver = both(rowRead)

const valueField = (value: ExprIR): string | undefined => {
  if (value.kind !== 'member') return undefined
  const object = accessor(value.object)
  return object.kind === 'member' &&
    object.object.kind === 'identifier' &&
    object.property === 'values'
    ? value.property
    : undefined
}
export const formValueBinding: DeclValueBinding = {
  swift(value, decl, ctx) {
    const field = valueField(value)
    return field === undefined
      ? undefined
      : `${ctx.ident(decl.name)}.binding(${ctx.stringLiteral(field)})`
  },
  kotlin(value, decl, ctx) {
    const field = valueField(value)
    if (field === undefined) return undefined
    const name = ctx.ident(decl.name)
    const key = ctx.stringLiteral(field)
    return {
      value: `${name}.values.value[${key}] ?: ""`,
      onChange: `{ ${name}.setValue(${key}, it) }`,
    }
  },
}
