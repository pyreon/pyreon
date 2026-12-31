import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan, isTernaryWithJSX } from '../../utils/ast'

export const noTernaryConditional: Rule = {
  meta: {
    id: 'pyreon/no-ternary-conditional',
    category: 'jsx',
    description:
      'Style preference for <Show> over a ternary with JSX branches. Opt-in — NOT a correctness or efficiency rule. Both render reactively, but they are not the same boundary: a compiled `{cond ? <a/> : <b/>}` whose branches make no read the compiler can see while built lowers to `_cond`, which keeps the mounted branch (components included) while the truthiness holds; `<Show>` keeps only compiled-template children and rebuilds a component child on every re-run. A ternary is fully valid and not slower.',
    // Opt-in: a ternary-with-JSX is not a bug and is not "less efficient" (a
    // lowered one keeps its branch where `<Show>` rebuilds), so this must not
    // gate CI on correct code — it was promoted to `error` under `strict`/`lib`.
    optIn: true,
    severity: 'warn',
    fixable: false,
    // `<Show>` is Solid's too. The other frameworks have none.
    notInCompat: ['react', 'preact', 'vue', 'svelte'],
  },
  create(context) {
    let jsxExpressionDepth = 0
    const callbacks: VisitorCallbacks = {
      JSXExpressionContainer() {
        jsxExpressionDepth++
      },
      'JSXExpressionContainer:exit'() {
        jsxExpressionDepth--
      },
      ConditionalExpression(node: any) {
        if (jsxExpressionDepth === 0) return
        if (!isTernaryWithJSX(node)) return
        context.report({
          message:
            'Ternary with JSX renders reactively (the compiler lowers it to `_cond`, which keeps the branch while the truthiness holds, or to `_mountSlot`). Style preference: `<Show when={…} fallback={…}>` reads more clearly — but a ternary is fully valid and not less efficient.',
          span: getSpan(node),
        })
      },
    }

    return callbacks
  },
}
