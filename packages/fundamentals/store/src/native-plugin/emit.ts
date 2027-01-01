import { madeIdentifier } from '@pyreon/native-compiler/plugin-api'
import type { EmitContext, ExprIR, ExtModuleItem, TypeIR } from '@pyreon/native-compiler/plugin-api'
import { type StoreComputed, type StoreIR, storeOf, storeScope } from './types'

type StoreField = StoreIR['fields'][number]

/** A whole number as a fractional one (`0` → `0.0`), for a field declared `Double`: Kotlin does not convert it. */
function asFractional(e: ExprIR): ExprIR {
  if (e.kind === 'literal') return typeof e.value === 'number' ? { ...e, float: true } : e

  return e.kind === 'unary' && e.op === '-' ? { ...e, argument: asFractional(e.argument) } : e
}

const FRACTION: TypeIR = { kind: 'number', float: true }

/** `type` without `null` and `undefined`. */
function present(type: TypeIR): TypeIR {
  const branches = type.kind === 'union' ? type.branches.filter(({ kind }) => kind !== 'null' && kind !== 'undefined') : [type]

  return branches.length === 1 ? branches[0]! : type
}

/** The native name of `type`. Kotlin has one fractional number here, a `Double`, which a `Float` of the app is too. */
const nameOf = (type: TypeIR, ctx: EmitContext): string => (ctx.target === 'kotlin' ? ctx.typeText(type).replace(/\bFloat\b/g, 'Double') : ctx.typeText(type))

/** The type that `ctx.argument` converts whole numbers to, where `type` is `Double` or a list of them. */
function fractional(type: TypeIR, ctx: EmitContext): TypeIR | undefined {
  if (type.kind !== 'array') return nameOf(type, ctx) === 'Double' ? FRACTION : undefined
  const element = fractional(type.element, ctx)

  return element && { kind: 'array', element }
}

/**
 * `value` written as a value of `declared`: `'a'` of `signal<Mode>('a')` is a `Mode`. A whole number where a `Double` is
 * declared is converted, a constant and a calculation too: neither language does that itself.
 */
function valueText(value: ExprIR, declared: TypeIR, ctx: EmitContext): string {
  const type = present(declared)
  const wanted = fractional(type, ctx)
  if (wanted !== undefined && type.kind === 'array' && value.kind === 'array' && value.elements.every((e) => e.kind !== 'spread')) {
    const items = value.elements.map((e) => valueText(e, type.element, ctx)).join(', ')

    return ctx.target === 'swift' ? `[${items}]` : `listOf(${items})`
  }

  return ctx.argument(wanted === undefined ? value : asFractional(value), wanted ?? declared, 4)
}

/** The state of a Kotlin field. Its type is written where the first value alone would give another one (`null`, a `String` of a `String?`). */
function kotlinState(field: StoreField, ctx: EmitContext): string {
  const { type, initial } = field
  const declared = nameOf(type, ctx)
  if (type.kind === 'array' && initial.kind === 'array' && initial.elements.length === 0) return `mutableStateOf<${declared}>(listOf())`
  const isNil = initial.kind === 'literal' && initial.value === null
  if (isNil) return `mutableStateOf<${declared.endsWith('?') ? declared : `${declared}?`}>(null)`
  const isItsOwnType = type.kind === 'unknown' || ctx.typeText(ctx.inferType(initial)) === declared

  return `mutableStateOf${isItsOwnType ? '' : `<${declared}>`}(${valueText(initial, type, ctx)})`
}

/**
 * The getter's native type: the explicit `computed<T>(…)` annotation, else what the emitter infers for the body —
 * the expression, or (statement body) the computed itself, which the member scope inferred from its first return.
 */
function computedType(computed: StoreComputed, ctx: EmitContext): TypeIR {
  if (computed.type !== undefined) return computed.type
  if (computed.expr !== undefined) return ctx.inferType(computed.expr)
  const type = ctx.inferType({ kind: 'call', callee: madeIdentifier(computed.name), args: [] })
  if (type.kind === 'unknown') {
    ctx.warnOnce(
      `defineStore: the type of block-body computed \`${computed.name}\` could not be inferred from its return — the native getter is typed \`Any\`, which its readers cannot use. Annotate it: \`computed<T>(() => { … })\`.`,
    )
  }
  return type
}

export function emitSwiftStore(item: ExtModuleItem, ctx: EmitContext): readonly string[] {
  const store = storeOf(item)
  return ctx.memberScope(storeScope(item), () => {
    const lines = [
      '@available(iOS 17.0, macOS 14.0, *)',
      '@Observable',
      `final class PyreonStore_${store.storeId}: PyreonStoreProtocol {`,
      `    static let shared = PyreonStore_${store.storeId}()`,
    ]
    for (const field of store.fields) lines.push(`    var ${ctx.ident(field.name)}: ${ctx.typeText(field.type)} = ${valueText(field.initial, field.type, ctx)}`)
    for (const computed of store.computeds ?? []) {
      const type = computedType(computed, ctx)
      const typeText = type.kind === 'unknown' ? 'Any' : ctx.typeText(type)
      if (computed.body !== undefined) {
        // The shared statement emitter — the same lines a component's
        // multi-statement computed getter carries. An empty `locals` map
        // seeds the body's own `let`s for inference.
        lines.push(
          `    var ${ctx.ident(computed.name)}: ${typeText} {`,
          ...ctx.statements(computed.body, 8, new Map()).map((line) => `        ${line}`),
          '    }',
        )
      } else {
        lines.push(`    var ${ctx.ident(computed.name)}: ${typeText} { ${ctx.expr(computed.expr!, 4)} }`)
      }
    }
    for (const method of store.methods ?? []) lines.push(`    ${ctx.functionDeclaration(method)}`)
    lines.push('    private init() {}', '}')
    return [lines.join('\n')]
  })
}

export function emitKotlinStore(item: ExtModuleItem, ctx: EmitContext): readonly string[] {
  const store = storeOf(item)
  return ctx.memberScope(storeScope(item), () => {
    const lines = [`object PyreonStore_${store.storeId} : PyreonStore {`]
    for (const field of store.fields) lines.push(`    var ${ctx.ident(field.name)} by ${kotlinState(field, ctx)}`)
    for (const computed of store.computeds ?? []) {
      if (computed.body !== undefined) {
        // A block-body getter needs its type spelled (kotlinc infers a
        // property type from an EXPRESSION getter only).
        const type = computedType(computed, ctx)
        lines.push(
          `    val ${ctx.ident(computed.name)}: ${ctx.typeText(type)} get() {`,
          ...ctx.statements(computed.body, 8, new Map()).map((line) => `        ${line}`),
          '    }',
        )
      } else if (computed.type !== undefined) {
        lines.push(`    val ${ctx.ident(computed.name)}: ${ctx.typeText(computed.type)} get() = ${ctx.expr(computed.expr!, 4)}`)
      } else {
        lines.push(`    val ${ctx.ident(computed.name)} get() = ${ctx.expr(computed.expr!, 4)}`)
      }
    }
    for (const method of store.methods ?? []) lines.push(`    ${ctx.functionDeclaration(method)}`)
    lines.push('}')
    return [lines.join('\n')]
  })
}
