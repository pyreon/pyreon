import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan } from '../../utils/ast'
import { isPortablePath, portablePathsFrom } from '../../utils/portable-paths'

/**
 * A Pyreon-flavoured component using `provide()` / `onMount()` with no
 * `nativeCompat()` marker.
 *
 * The `*-compat` JSX runtimes wrap every user component in
 * `wrapCompatComponent`, because a component of their framework runs its body
 * again with each render. In React and Preact mode that also happens to a
 * Pyreon component nobody marked: when its parent renders again, and when a
 * signal changes that its body reads. `onMount()`, `effect()` and the other
 * hooks then end and start again, and a signal made in the body goes back to
 * its first value. A marked component runs its body once.
 *
 * What makes this worth a static rule is that the obvious test passes: with a
 * single render nothing is wrong. It takes a second one to see it.
 *
 * `nativeCompat(Component)` routes the component through `h(type, props)`
 * directly and costs one call.
 */
const SETUP_CALLS = new Set(['provide', 'onMount', 'onUnmount', 'onUpdate', 'effect'])


export const requireNativeCompatMarker: Rule = {
  meta: {
    id: 'pyreon/require-native-compat-marker',
    category: 'portable',
    description:
      'A component using `provide()` / `onMount()` without `nativeCompat()` — in a React or Preact compat app its body runs again with each render, so its hooks start again and a signal made in it loses its value. A test that renders once cannot see it.',
    severity: 'warn',
    optIn: true,
    fixable: false,
    schema: { portablePaths: 'string[]' },
  },
  create(context) {
    const paths = portablePathsFrom(context)
    if (!isPortablePath(context.getFilePath(), paths)) return {}

    const source = context.getSourceText?.() ?? ''
    // One marker anywhere in the file is enough — components are marked at
    // their export, not at their declaration.
    const fileHasMarker = /\bnativeCompat\s*\(/.test(source)

    /** Shared by both declaration forms. */
    const checkComponent = (id: any, body: any): void => {
      if (fileHasMarker) return
      if (id?.type !== 'Identifier') return
      const name = String(id.name)
      // Components are PascalCase by convention; a helper is not a component.
      if (!/^[A-Z]/.test(name)) return

      let found: string | null = null
      const walk = (n: any, d = 0): void => {
        if (!n || typeof n !== 'object' || d > 8 || found !== null) return
        if (
          n.type === 'CallExpression' &&
          n.callee?.type === 'Identifier' &&
          SETUP_CALLS.has(String(n.callee.name))
        ) {
          found = String(n.callee.name)
          return
        }
        for (const k of Object.keys(n)) {
          if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'parent') continue
          const v = (n as Record<string, unknown>)[k]
          if (Array.isArray(v)) for (const c of v) walk(c, d + 1)
          else if (v && typeof v === 'object') walk(v, d + 1)
        }
      }
      walk(body)
      if (found === null) return

      context.report({
        message: `\`${name}\` calls \`${found}()\` at setup but nothing in this file marks a component with \`nativeCompat()\`. In a React or Preact compat app the body of an unmarked component runs again when its parent renders again, and when a signal changes that the body reads: its hooks and effects start again, and a signal made in it goes back to its first value. A test that renders once does not see it. Wrap the export: \`export default nativeCompat(${name})\`.`,
        span: getSpan(id),
      })
    }

    const callbacks: VisitorCallbacks = {
      FunctionDeclaration(node: any) {
        checkComponent(node?.id, node?.body)
      },

      // `export const Shell = (props) => {…}` — for components this is the
      // MORE common form, and checking only declarations left it exempt.
      VariableDeclarator(node: any) {
        const init = node?.init
        if (init?.type !== 'ArrowFunctionExpression' && init?.type !== 'FunctionExpression') return
        checkComponent(node?.id, init.body)
      },
    }
    return callbacks
  },
}
