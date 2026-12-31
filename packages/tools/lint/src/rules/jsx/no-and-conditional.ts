import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan, isLogicalAndWithJSX } from '../../utils/ast'

export const noAndConditional: Rule = {
  meta: {
    id: 'pyreon/no-and-conditional',
    category: 'jsx',
    description:
      'Style preference for <Show> over `&&` with JSX. Opt-in — NOT a correctness rule. Both render reactively, but they are not the same boundary: a compiled `{cond && <el/>}` whose branch makes no read the compiler can see while built lowers to `_cond`, which keeps the mounted branch (components included) while the truthiness holds; `<Show>` keeps only compiled-template children and rebuilds a component child on every re-run. `<Show>` adds `fallback`, but bare `&&` is fully valid conditional rendering.',
    // Opt-in: `&&`-with-JSX is not a bug, so this must not gate CI on correct
    // code — it was promoted to `error` under `strict`/`lib`, firing on every
    // valid conditional.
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
      LogicalExpression(node: any) {
        if (jsxExpressionDepth === 0) return
        if (!isLogicalAndWithJSX(node)) return
        context.report({
          message:
            '`&&` with JSX renders reactively (the compiler lowers it to `_cond`, which keeps the branch while the truthiness holds, or to `_mountSlot`). Style preference: `<Show when={…}>` reads more clearly and offers `fallback` — but bare `&&` is fully valid.',
          span: getSpan(node),
        })
      },
    }

    return callbacks
  },
}
