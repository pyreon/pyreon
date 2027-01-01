import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan, isCallTo, walkSubtree } from '../../utils/ast'
import { compatLayerOf } from '../../utils/compat-layer'

const NEEDS_CLEANUP = new Set(['setInterval', 'addEventListener'])

/** What a component calls to clean up, apart from the function that `onMount` returns. Solid's `onMount` takes none. */
const cleanupHook = (layer: string | null): string => {
  if (layer === 'solid') return 'onCleanup'

  return layer === 'svelte' ? 'onDestroy' : 'onUnmount'
}

const isBlockFunction = (node: any): boolean =>
  (node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression') && node.body?.type === 'BlockStatement'

export const noMissingCleanup: Rule = {
  meta: {
    id: 'pyreon/no-missing-cleanup',
    category: 'lifecycle',
    description:
      'Warn when onMount uses setInterval/addEventListener and the component has no cleanup: a function that onMount returns, or onUnmount.',
    severity: 'warn',
    fixable: false,
  },
  create(context) {
    /** The file and the functions around the current node, innermost last. */
    const around: any[] = []
    const enter = (node: any): void => void around.push(node)
    const leave = (): void => void around.pop()

    const callbacks: VisitorCallbacks = {
      Program: enter,
      FunctionDeclaration: enter,
      'FunctionDeclaration:exit': leave,
      FunctionExpression: enter,
      'FunctionExpression:exit': leave,
      ArrowFunctionExpression: enter,
      'ArrowFunctionExpression:exit': leave,
      CallExpression(node: any) {
        if (!isCallTo(node, 'onMount') || !isBlockFunction(node.arguments[0])) return

        let hasCleanupTarget = false
        let hasReturn = false

        walkSubtree(node.arguments[0].body, (n) => {
          if (n.type === 'CallExpression') {
            const callee = n.callee
            if (callee?.type === 'Identifier' && NEEDS_CLEANUP.has(callee.name)) {
              hasCleanupTarget = true
            }
            if (
              callee?.type === 'MemberExpression' &&
              callee.property?.type === 'Identifier' &&
              NEEDS_CLEANUP.has(callee.property.name)
            ) {
              hasCleanupTarget = true
            }
          }
          if (n.type === 'ReturnStatement' && n.argument) {
            hasReturn = true
          }
        })
        if (!hasCleanupTarget || hasReturn) return

        const layer = compatLayerOf(context.getFilePath(), context.getSourceText())
        const hook = cleanupHook(layer)
        let hasHook = false
        walkSubtree(around.at(-1), (n) => {
          if (isCallTo(n, hook)) hasHook = true
        })
        if (hasHook) return

        context.report({
          message:
            layer === 'solid'
              ? '`onMount` uses `setInterval`/`addEventListener`, and the component has no `onCleanup` — this will cause a memory leak.'
              : '`onMount` uses `setInterval`/`addEventListener` without returning a cleanup function — this will cause a memory leak.',
          span: getSpan(node),
        })
      },
    }

    return callbacks
  },
}
