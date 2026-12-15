import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan } from '../../utils/ast'

/** The parts of the oxc nodes this rule reads. */
interface Spanned {
  readonly type: string
  readonly start: number
  readonly end: number
}

interface Named extends Spanned {
  readonly name?: string
}

interface CallNode extends Spanned {
  readonly callee?: Named & { readonly property?: Named; readonly object?: Named }
  readonly arguments?: readonly Spanned[]
}

interface JsxAttributeNode extends Spanned {
  readonly name?: Named
  readonly argument?: Spanned
}

interface JsxOpeningNode extends Spanned {
  readonly attributes?: readonly JsxAttributeNode[]
}

interface ImportNode extends Spanned {
  readonly source?: { readonly value?: string }
  readonly specifiers?: readonly (Spanned & { readonly imported?: Named; readonly local?: Named })[]
}

interface PatternProperty extends Spanned {
  readonly key?: Named
  readonly value?: Named
}

interface DeclaratorNode extends Spanned {
  readonly id?: Named & { readonly properties?: readonly PatternProperty[] }
  readonly init?: CallNode | null
}

/** A candidate: an element spreading a `register(…)` call and setting `id`. */
interface Candidate {
  readonly call: CallNode
  readonly idAttr: JsxAttributeNode
}

/** `name` bound to a call of `fn`: kept as `fn\0name` until the imports are known. */
const bindingKey = (fn: string, name: string): string => `${fn}\0${name}`

/** The names of `entries` whose call target is a Pyreon import. */
function boundToPyreon(entries: Set<string>, imported: Set<string>): Set<string> {
  const out = new Set<string>()
  for (const entry of entries) {
    const [fn, name] = entry.split('\0') as [string, string]
    if (imported.has(fn)) out.add(name)
  }

  return out
}

/** The object a candidate's `register` is called on (`'form'` for a destructured one), or null when it is not a Pyreon binding. */
function pyreonFormOf(call: CallNode, objects: Set<string>, registers: Set<string>): Named | 'form' | null {
  const callee = call.callee
  if (
    callee?.type === 'MemberExpression' &&
    callee.property?.name === 'register' &&
    callee.object?.type === 'Identifier' &&
    objects.has(callee.object.name ?? '')
  ) {
    return callee.object
  }

  return callee?.type === 'Identifier' && registers.has(callee.name ?? '') ? 'form' : null
}

/**
 * An element that spreads the `register(…)` of a Pyreon form binding and also
 * sets `id`.
 *
 * `register()` returns its own `id`, the one `labelProps()` and
 * focus-on-error (`focusFirstError`) use. In either order the two collide:
 * with the spread last the generated id wins, so a hand-written `<label for>`
 * points at nothing; with `id` last, `labelProps().for` points at an id the
 * field no longer has and a failed submit cannot focus it. A JSX spread
 * cannot warn at runtime, and TypeScript flags only the first order on fully
 * typed elements. Only a `register` of a binding returned by a function
 * imported from a Pyreon package (`useForm`, `useFormContext`, `useField`) is
 * checked: another library's (react-hook-form's, in a compat project) returns
 * no id. The MCP `validate` detector reports the same shape as
 * `register-spread-with-id`, with the same scope.
 */
export const noIdWithRegisterSpread: Rule = {
  meta: {
    id: 'pyreon/no-id-with-register-spread',
    category: 'form',
    description:
      'An element that spreads a `@pyreon/form` `register(…)` must not also set `id`: the ids collide and the label or focus-on-error misses the field. Label it with `labelProps()`.',
    severity: 'warn',
    fixable: false,
  },
  create(context) {
    const text = (node: Spanned): string => context.getSourceText().slice(node.start, node.end)
    const imported = new Set<string>()
    const objects = new Set<string>()
    const registers = new Set<string>()
    const candidates: Candidate[] = []

    const report = ({ call, idAttr }: Candidate, form: Named | 'form'): void => {
      const first = call.arguments?.[0]
      const label = `${form === 'form' ? 'form' : text(form)}.labelProps(${first ? text(first) : ''})`
      const consequence =
        idAttr.start < call.start
          ? 'The spread wins, so a `<label for>` naming your id points at nothing.'
          : 'Your `id` wins, so `labelProps().for` points at an id the field no longer has, and a failed submit cannot focus the field.'
      context.report({
        message: `\`id\` beside \`{...${text(call)}}\`: \`register()\` returns its own \`id\`, which \`labelProps()\` and focus-on-error use. ${consequence} Drop \`id\` and label the field with \`<label {...${label}}>\`.`,
        span: getSpan(idAttr),
      })
    }

    const callbacks: VisitorCallbacks = {
      ImportDeclaration(node: ImportNode) {
        if (!node.source?.value?.startsWith('@pyreon/')) return
        for (const sp of node.specifiers ?? []) {
          if (sp.type === 'ImportSpecifier' && sp.local?.name) imported.add(sp.local.name)
        }
      },
      VariableDeclarator(node: DeclaratorNode) {
        const callee = node.init?.type === 'CallExpression' ? node.init.callee : undefined
        if (callee?.type !== 'Identifier' || callee.name === undefined) return
        if (node.id?.type === 'Identifier' && node.id.name) objects.add(bindingKey(callee.name, node.id.name))
        for (const p of node.id?.type === 'ObjectPattern' ? (node.id.properties ?? []) : []) {
          if (p.key?.name === 'register' && p.value?.type === 'Identifier' && p.value.name) {
            registers.add(bindingKey(callee.name, p.value.name))
          }
        }
      },
      JSXOpeningElement(node: JsxOpeningNode) {
        let call: CallNode | undefined
        let idAttr: JsxAttributeNode | undefined
        for (const a of node.attributes ?? []) {
          if (a.type === 'JSXSpreadAttribute' && a.argument?.type === 'CallExpression') call ??= a.argument as CallNode
          else if (a.type === 'JSXAttribute' && a.name?.type === 'JSXIdentifier' && a.name.name === 'id') idAttr = a
        }
        if (call && idAttr) candidates.push({ call, idAttr })
      },
      'Program:exit'() {
        if (imported.size === 0) return
        const formObjects = boundToPyreon(objects, imported)
        const formRegisters = boundToPyreon(registers, imported)
        for (const c of candidates) {
          const form = pyreonFormOf(c.call, formObjects, formRegisters)
          if (form !== null) report(c, form)
        }
      },
    }

    return callbacks
  },
}
