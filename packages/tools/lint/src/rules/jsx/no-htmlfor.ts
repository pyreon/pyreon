import type { Rule, VisitorCallbacks } from '../../types'
import { getJSXAttribute, getSpan } from '../../utils/ast'
import { renameAttributeFix } from '../../utils/fix'

export const noHtmlFor: Rule = {
  meta: {
    id: 'pyreon/no-htmlfor',
    category: 'jsx',
    description: 'Use `for` instead of `htmlFor` — Pyreon uses standard HTML attributes.',
    severity: 'error',
    fixable: true,
    notInCompat: ['react', 'preact'],
  },
  create(context) {
    const callbacks: VisitorCallbacks = {
      JSXOpeningElement(node: any) {
        const attribute = getJSXAttribute(node, 'htmlFor')
        if (!attribute) return
        context.report({
          message: 'Use `for` instead of `htmlFor` — Pyreon uses standard HTML attributes.',
          span: getSpan(attribute),
          ...renameAttributeFix(node, attribute, 'for'),
        })
      },
    }

    return callbacks
  },
}
