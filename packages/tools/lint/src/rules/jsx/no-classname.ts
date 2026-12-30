import type { Rule, VisitorCallbacks } from '../../types'
import { getJSXAttribute, getSpan } from '../../utils/ast'
import { renameAttributeFix } from '../../utils/fix'

export const noClassName: Rule = {
  meta: {
    id: 'pyreon/no-classname',
    category: 'jsx',
    description: 'Use `class` instead of `className` — Pyreon uses standard HTML attributes.',
    severity: 'error',
    fixable: true,
    notInCompat: ['react', 'preact'],
  },
  create(context) {
    const callbacks: VisitorCallbacks = {
      JSXOpeningElement(node: any) {
        const attribute = getJSXAttribute(node, 'className')
        if (!attribute) return
        context.report({
          message: 'Use `class` instead of `className` — Pyreon uses standard HTML attributes.',
          span: getSpan(attribute),
          ...renameAttributeFix(node, attribute, 'class'),
        })
      },
    }

    return callbacks
  },
}
