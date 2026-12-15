import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan } from '../../utils/ast'

/** The parts of the oxc JSX / call nodes this rule reads. */
interface Spanned {
  readonly type: string
  readonly start: number
  readonly end: number
}

interface Named extends Spanned {
  readonly name?: string
}

interface CallNode extends Spanned {
  readonly callee?: Spanned & { readonly property?: Named; readonly object?: Spanned; readonly name?: string }
  readonly arguments?: readonly Spanned[]
}

interface JsxAttributeNode extends Spanned {
  readonly name?: Named
  readonly argument?: Spanned
}

interface JsxOpeningNode extends Spanned {
  readonly attributes?: readonly JsxAttributeNode[]
}

/** The `register(…)` call a JSX spread passes (`{...form.register('x')}`, `{...register('x')}`), or null. */
function registerCall(arg: Spanned | undefined): CallNode | null {
  if (arg?.type !== 'CallExpression') return null
  const call = arg as CallNode
  const callee = call.callee
  const name =
    callee?.type === 'MemberExpression' && callee.property?.type === 'Identifier'
      ? callee.property.name
      : callee?.type === 'Identifier'
        ? callee.name
        : undefined

  return name === 'register' ? call : null
}

/**
 * An element that spreads a form `register(…)` result and also sets `id`.
 *
 * `register()` returns its own `id`, the one `labelProps()` / `errorProps()`
 * pair with. In either order the two collide: with `id` before the spread the
 * generated id wins, so a hand-written `<label for>` points at nothing (the
 * label no longer focuses the field, and screen readers lose it); with `id`
 * after the spread, `labelProps().for` and the error's `aria-describedby`
 * point at an id the field no longer has. A JSX spread cannot warn at runtime,
 * and TypeScript flags only the first order on fully typed elements. The MCP
 * `validate` detector reports the same shape as `register-spread-with-id`.
 */
export const noIdWithRegisterSpread: Rule = {
  meta: {
    id: 'pyreon/no-id-with-register-spread',
    category: 'form',
    description:
      'An element that spreads `register(…)` must not also set `id`: the two ids collide and the label or error points at nothing. Label it with `labelProps()`.',
    severity: 'warn',
    fixable: false,
  },
  create(context) {
    const text = (node: Spanned): string => context.getSourceText().slice(node.start, node.end)
    const callbacks: VisitorCallbacks = {
      JSXOpeningElement(node: JsxOpeningNode) {
        let call: CallNode | null = null
        let idAttr: JsxAttributeNode | null = null
        for (const a of node.attributes ?? []) {
          if (a.type === 'JSXSpreadAttribute') call ??= registerCall(a.argument)
          else if (a.type === 'JSXAttribute' && a.name?.type === 'JSXIdentifier' && a.name.name === 'id') idAttr = a
        }
        if (!call || !idAttr) return
        const object = call.callee?.type === 'MemberExpression' ? call.callee.object : undefined
        const form = object ? text(object) : 'form'
        const first = call.arguments?.[0]
        const field = first ? text(first) : "'field'"
        const idFirst = idAttr.start < call.start
        context.report({
          message: `\`id\` beside \`{...${text(call)}}\`: \`register()\` returns its own \`id\`, which \`labelProps()\` and \`errorProps()\` pair with. ${
            idFirst
              ? 'The spread wins, so a `<label for>` naming your id points at nothing.'
              : "Your `id` wins, so `labelProps().for` and the error's `aria-describedby` point at an id the field no longer has."
          } Drop \`id\` and label the field with \`<label {...${form}.labelProps(${field})}>\`.`,
          span: getSpan(idAttr),
        })
      },
    }

    return callbacks
  },
}
