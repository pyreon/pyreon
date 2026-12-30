import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan } from '../../utils/ast'
import { COMPAT_LAYERS } from '../../utils/compat-layer'

export const noRawAddEventListener: Rule = {
  meta: {
    id: 'pyreon/no-raw-addeventlistener',
    category: 'hooks',
    description: 'Suggest useEventListener() instead of raw .addEventListener() calls.',
    severity: 'info',
    fixable: false,
    // `useEventListener` works in a component of a layer too, once for each run of its body.
    // What the framework has for this is right there, so there is nothing to suggest.
    notInCompat: COMPAT_LAYERS,
    schema: { exemptPaths: 'string[]' },
  },
  create(context) {
    // Configurable `exemptPaths` — for packages that IMPLEMENT the cleanup
    // wrapper this rule recommends (they can't use themselves). Configure
    // per-project; user apps typically leave empty.

    const callbacks: VisitorCallbacks = {
      CallExpression(node: any) {
        const callee = node.callee
        if (!callee || callee.type !== 'MemberExpression') return
        if (callee.property?.type !== 'Identifier' || callee.property.name !== 'addEventListener')
          return
        context.report({
          message:
            'Raw `.addEventListener()` — consider using `useEventListener()` from `@pyreon/hooks` for auto-cleanup on unmount.',
          span: getSpan(node),
        })
      },
    }

    return callbacks
  },
}
